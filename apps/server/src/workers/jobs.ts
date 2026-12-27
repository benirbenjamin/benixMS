import { computeAccess, formatMoney } from '@benixms/shared';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { queueEmail } from '../email/service.js';
import { logger } from '../logger.js';
import { isReportScheduleDue, reportPeriodForKind } from '../lib/schedule.js';
import { notifyOncePerDay } from '../services/notification.service.js';
import { generateReportPdf } from '../services/pdf.service.js';
import { getPeriodReport } from '../services/report.service.js';

const dayKey = (now: Date) => now.toISOString().slice(0, 10);

async function safely(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    logger.warn({ err, job: name }, 'Scheduled job failed');
  }
}

/**
 * Periodic business jobs. All writes are idempotent/deduplicated per day (or per
 * schedule period) so running this more than once does not duplicate emails or
 * notifications.
 */
export async function runScheduledJobs(now = new Date()): Promise<void> {
  await safely('subscription-reminders', () => subscriptionReminders(now));
  await safely('overdue-debts', () => overdueDebtReminders(now));
  await safely('scheduled-reports', () => scheduledReports(now));
  await safely('low-stock-digest', () => lowStockDigest());
}

async function subscriptionReminders(now: Date): Promise<void> {
  const subs = await prisma.subscription.findMany({
    include: {
      plan: true,
      business: {
        include: {
          members: {
            where: { role: 'OWNER', active: true },
            include: { user: { select: { email: true } } },
          },
        },
      },
    },
  });
  for (const sub of subs) {
    const access = computeAccess(
      sub.currentPeriodEnd,
      now,
      sub.graceDays ?? config.policy.graceDays,
      sub.status,
    );
    if (access.state === 'active' || access.state === 'none') continue;

    await notifyOncePerDay({
      businessId: sub.businessId,
      type: 'SUBSCRIPTION',
      title: 'Subscription reminder',
      message: access.message,
    });

    if (access.state === 'grace_warning' || access.state === 'expired') {
      const ownerEmail = sub.business.members[0]?.user.email;
      if (ownerEmail) {
        await queueEmail({
          businessId: sub.businessId,
          to: ownerEmail,
          template: 'subscription',
          language: sub.business.language,
          businessName: sub.business.name,
          dedupeKey: `sub-reminder:${sub.businessId}:${access.state}:${dayKey(now)}`,
          vars: { subject: `${sub.plan.name} subscription reminder`, message: access.message },
        });
      }
    }
  }
}

async function overdueDebtReminders(now: Date): Promise<void> {
  const overdue = await prisma.invoice.findMany({
    where: { balanceDue: { gt: 0 }, dueDate: { lt: now }, customerId: { not: null } },
    include: {
      customer: true,
      business: { select: { id: true, name: true, language: true, currency: true } },
    },
  });

  const byCustomer = new Map<
    string,
    {
      customerId: string;
      businessId: string;
      businessName: string;
      language: string;
      currency: string;
      email: string | null;
      name: string;
      balance: number;
    }
  >();
  for (const inv of overdue) {
    if (!inv.customer || !inv.customerId) continue;
    if (byCustomer.has(inv.customerId)) continue;
    byCustomer.set(inv.customerId, {
      customerId: inv.customerId,
      businessId: inv.businessId,
      businessName: inv.business.name,
      language: inv.business.language,
      currency: inv.business.currency,
      email: inv.customer.email,
      name: inv.customer.name,
      balance: Number(inv.customer.outstandingBalance),
    });
  }

  const totals = new Map<string, { count: number; amount: number; currency: string }>();
  for (const c of byCustomer.values()) {
    const t = totals.get(c.businessId) ?? { count: 0, amount: 0, currency: c.currency };
    t.count += 1;
    t.amount += c.balance;
    totals.set(c.businessId, t);

    if (c.email && c.balance > 0) {
      await queueEmail({
        businessId: c.businessId,
        to: c.email,
        template: 'debt_reminder',
        language: c.language,
        businessName: c.businessName,
        dedupeKey: `debt-reminder:${c.customerId}:${dayKey(now)}`,
        vars: {
          businessName: c.businessName,
          customerName: c.name,
          balance: formatMoney(c.balance, c.currency),
        },
      });
    }
  }

  for (const [businessId, t] of totals) {
    await notifyOncePerDay({
      businessId,
      type: 'OVERDUE_DEBTS',
      title: 'Overdue customer debts',
      message: `${t.count} customer(s) have overdue balances totalling ${formatMoney(t.amount, t.currency)}`,
    });
  }
}

async function scheduledReports(now: Date): Promise<void> {
  const schedules = await prisma.reportSchedule.findMany({
    where: { isActive: true },
    include: { business: true },
  });
  for (const s of schedules) {
    if (!isReportScheduleDue(s.kind, s.lastRunAt, now)) continue;
    const period = reportPeriodForKind(s.kind);
    const report = await getPeriodReport(s.businessId, period, undefined, undefined, {
      includeSlowMoving: false,
      compare: false,
    });
    const pdf = await generateReportPdf(report, s.business, s.business.currency);
    const recipients = (s.recipients ?? []).filter((e) => typeof e === 'string' && e.includes('@'));
    for (const to of recipients) {
      await queueEmail({
        businessId: s.businessId,
        to,
        template: 'report',
        language: s.language ?? s.business.language,
        businessName: s.business.name,
        dedupeKey: `report-schedule:${s.id}:${dayKey(now)}:${to}`,
        vars: {
          businessName: s.business.name,
          period: period.replace(/_/g, ' '),
          revenue: formatMoney(report.revenue, s.business.currency),
          cogs: formatMoney(report.cogs, s.business.currency),
          grossProfit: formatMoney(report.grossProfit, s.business.currency),
          expenses: formatMoney(report.expenses, s.business.currency),
          netProfit: formatMoney(report.netProfit, s.business.currency),
          cashReceived: formatMoney(report.cashReceived, s.business.currency),
        },
        attachments: [{ filename: `report-${period}.pdf`, contentBase64: pdf.toString('base64') }],
      });
    }
    await prisma.reportSchedule.update({ where: { id: s.id }, data: { lastRunAt: now } });
  }
}

async function lowStockDigest(): Promise<void> {
  const products = await prisma.product.findMany({
    where: { deletedAt: null, isActive: true },
    select: { businessId: true, quantityOnHand: true, minStockLevel: true },
  });
  const byBusiness = new Map<string, number>();
  for (const p of products) {
    if (Number(p.quantityOnHand) <= Number(p.minStockLevel)) {
      byBusiness.set(p.businessId, (byBusiness.get(p.businessId) ?? 0) + 1);
    }
  }
  for (const [businessId, count] of byBusiness) {
    await notifyOncePerDay({
      businessId,
      type: 'LOW_STOCK_DIGEST',
      title: 'Low stock',
      message: `${count} product(s) are at or below their minimum stock level.`,
    });
  }
}
