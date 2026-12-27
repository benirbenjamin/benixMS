import { roundMoney } from '@benixms/shared';
import { prisma } from '../db.js';
import { toPlain } from '../lib/serialize.js';

export async function getAdminOverview() {
  const [businesses, activeSubs, payments, aiRows, emailCount] = await Promise.all([
    prisma.business.count(),
    prisma.subscription.count({ where: { status: 'ACTIVE' } }),
    prisma.subscriptionPayment.findMany({ where: { status: 'PAID' }, select: { amount: true } }),
    prisma.aiToolExecution.aggregate({
      _count: { _all: true },
      _sum: { tokensIn: true, tokensOut: true },
    }),
    prisma.emailLog.count(),
  ]);
  const revenue = roundMoney(payments.reduce((a, p) => a + Number(p.amount), 0));
  return {
    totalBusinesses: businesses,
    activeSubscriptions: activeSubs,
    platformRevenue: revenue,
    aiRequests: aiRows._count._all,
    aiTokensIn: aiRows._sum.tokensIn ?? 0,
    aiTokensOut: aiRows._sum.tokensOut ?? 0,
    emailCount,
  };
}

export async function listAdminBusinesses(query: { search?: string } = {}) {
  const where: Record<string, unknown> = {};
  if (query.search) {
    where.OR = [
      { name: { contains: query.search, mode: 'insensitive' } },
      { email: { contains: query.search, mode: 'insensitive' } },
    ];
  }
  const businesses = await prisma.business.findMany({
    where: where as never,
    include: { subscription: { include: { plan: true } } },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  const enriched = await Promise.all(
    businesses.map(async (b) => {
      const [members, devices, products] = await Promise.all([
        prisma.businessMember.count({ where: { businessId: b.id } }),
        prisma.device.count({ where: { businessId: b.id } }),
        prisma.product.count({ where: { businessId: b.id, deletedAt: null } }),
      ]);
      return {
        id: b.id,
        name: b.name,
        businessType: b.businessType,
        email: b.email,
        suspended: b.suspended,
        suspendedAt: b.suspendedAt,
        suspendedReason: b.suspendedReason,
        createdAt: b.createdAt,
        subscription: b.subscription
          ? {
              plan: b.subscription.plan.name,
              status: b.subscription.status,
              currentPeriodEnd: b.subscription.currentPeriodEnd,
              graceDays: b.subscription.graceDays,
            }
          : null,
        members,
        devices,
        products,
      };
    }),
  );
  return enriched;
}

export async function listAdminPayments() {
  const payments = await prisma.subscriptionPayment.findMany({
    include: { business: { select: { name: true } }, plan: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return toPlain(payments);
}

export async function listAdminEmails() {
  const emails = await prisma.emailLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      id: true,
      businessId: true,
      toEmail: true,
      subject: true,
      template: true,
      status: true,
      attempts: true,
      lastError: true,
      sentAt: true,
      createdAt: true,
    },
  });
  return toPlain(emails);
}

export async function getAdminAiUsage() {
  const [totals, byTool, recent] = await Promise.all([
    prisma.aiToolExecution.aggregate({
      _count: { _all: true },
      _sum: { tokensIn: true, tokensOut: true },
    }),
    prisma.aiToolExecution.groupBy({
      by: ['toolName'],
      _count: { _all: true },
      _sum: { tokensIn: true, tokensOut: true },
    }),
    prisma.aiToolExecution.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
  ]);
  return {
    totalRequests: totals._count._all,
    tokensIn: totals._sum.tokensIn ?? 0,
    tokensOut: totals._sum.tokensOut ?? 0,
    byTool: byTool.map((t) => ({
      toolName: t.toolName,
      count: t._count._all,
      tokensIn: t._sum.tokensIn ?? 0,
      tokensOut: t._sum.tokensOut ?? 0,
    })),
    recent: toPlain(recent),
  };
}

export async function listAuditLogs() {
  const logs = await prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  return toPlain(logs);
}
