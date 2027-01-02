import { roundMoney } from '@benixms/shared';
import { prisma } from '../db.js';
import { hashPassword } from '../lib/password.js';
import { ApiError } from '../lib/errors.js';
import { toPlain } from '../lib/serialize.js';
import { getDeepSeekBalance } from '../ai/deepseek.js';
import { sendSubscriptionPaymentMessage } from './billing-message.service.js';
import { countOpenTickets } from './support.service.js';
import { activateOrExtendSubscription, effectivePriceForMonths } from './subscription.service.js';
import { isWhatsAppConfigured } from './whatsapp.service.js';

export async function getAdminOverview() {
  const [businesses, activeSubs, payments, aiRows, emailCount, users, pendingPayments, openTickets] = await Promise.all([
    prisma.business.count(),
    prisma.subscription.count({ where: { status: 'ACTIVE' } }),
    prisma.subscriptionPayment.findMany({ where: { status: 'PAID' }, select: { amount: true, baseAmount: true } }),
    prisma.aiToolExecution.aggregate({
      _count: { _all: true },
      _sum: { tokensIn: true, tokensOut: true },
    }),
    prisma.emailLog.count(),
    prisma.user.count(),
    prisma.subscriptionPayment.count({ where: { status: 'PENDING' } }),
    countOpenTickets(),
  ]);
  const revenue = roundMoney(
    payments.reduce((a, p) => a + Number(p.baseAmount ?? p.amount), 0),
  );
  return {
    totalBusinesses: businesses,
    activeSubscriptions: activeSubs,
    platformRevenue: revenue,
    platformBaseCurrency: 'RWF',
    aiRequests: aiRows._count._all,
    aiTokensIn: aiRows._sum.tokensIn ?? 0,
    aiTokensOut: aiRows._sum.tokensOut ?? 0,
    emailCount,
    totalUsers: users,
    pendingPayments,
    openTickets,
    smtpConfigured: Boolean(process.env.SMTP_PASSWORD),
    whatsappConfigured: isWhatsAppConfigured(),
    flutterwaveConfigured: Boolean(process.env.FLUTTERWAVE_SECRET_KEY),
  };
}

export async function getAdminAiBalance() {
  return getDeepSeekBalance();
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
              planId: b.subscription.planId,
              plan: b.subscription.plan.name,
              status: b.subscription.status,
              currentPeriodStart: b.subscription.currentPeriodStart,
              currentPeriodEnd: b.subscription.currentPeriodEnd,
              graceDays: b.subscription.graceDays,
              customMonthlyPrice:
                b.subscription.customMonthlyPrice != null ? Number(b.subscription.customMonthlyPrice) : null,
              customPriceNote: b.subscription.customPriceNote,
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

export async function listAdminUsers(query: { search?: string } = {}) {
  const where: Record<string, unknown> = {};
  if (query.search) {
    where.OR = [
      { name: { contains: query.search, mode: 'insensitive' } },
      { email: { contains: query.search, mode: 'insensitive' } },
    ];
  }
  const users = await prisma.user.findMany({
    where: where as never,
    select: {
      id: true,
      name: true,
      email: true,
      language: true,
      emailVerified: true,
      isPlatformAdmin: true,
      suspended: true,
      suspendedAt: true,
      suspendedReason: true,
      createdAt: true,
      updatedAt: true,
      memberships: {
        select: {
          role: true,
          active: true,
          business: {
            select: {
              id: true,
              name: true,
              phone: true,
              email: true,
              subscription: {
                select: {
                  planId: true,
                  status: true,
                  currentPeriodEnd: true,
                  customMonthlyPrice: true,
                  plan: { select: { name: true } },
                },
              },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  return toPlain(users);
}

export async function updateAdminUser(
  userId: string,
  input: {
    name?: string;
    email?: string;
    isPlatformAdmin?: boolean;
    suspended?: boolean;
    reason?: string;
    password?: string;
  },
  adminUserId?: string,
) {
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
  const data: Record<string, unknown> = {};
  if (input.name !== undefined) {
    if (!input.name.trim()) throw new ApiError(400, 'INVALID_NAME', 'Name cannot be empty');
    data.name = input.name.trim();
  }
  if (input.email !== undefined) {
    const email = input.email.trim().toLowerCase();
    if (!email) throw new ApiError(400, 'INVALID_EMAIL', 'Email cannot be empty');
    if (email !== existing.email) {
      const taken = await prisma.user.findUnique({ where: { email } });
      if (taken) throw new ApiError(409, 'EMAIL_IN_USE', 'Another user already uses this email');
    }
    data.email = email;
  }
  if (input.isPlatformAdmin !== undefined) data.isPlatformAdmin = input.isPlatformAdmin;
  if (input.suspended !== undefined) {
    data.suspended = input.suspended;
    data.suspendedAt = input.suspended ? new Date() : null;
    data.suspendedReason = input.suspended ? input.reason ?? 'Suspended by administrator' : null;
  }
  let passwordChanged = false;
  if (input.password) {
    if (input.password.length < 8) throw new ApiError(400, 'WEAK_PASSWORD', 'Password must be at least 8 characters');
    data.passwordHash = await hashPassword(input.password);
    passwordChanged = true;
  }
  const updated = await prisma.user.update({
    where: { id: userId },
    data: data as never,
    select: {
      id: true,
      name: true,
      email: true,
      language: true,
      emailVerified: true,
      isPlatformAdmin: true,
      suspended: true,
      suspendedAt: true,
      suspendedReason: true,
      createdAt: true,
    },
  });
  if (input.suspended === true || passwordChanged) {
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  await prisma.auditLog.create({
    data: {
      businessId: null,
      userId: adminUserId ?? null,
      action: 'admin.user_update',
      entityType: 'User',
      entityId: userId,
      metadata: {
        changed: Object.keys(data),
        suspended: input.suspended,
        isPlatformAdmin: input.isPlatformAdmin,
      } as never,
    },
  }).catch(() => undefined);
  return updated;
}

export async function listAdminPlans() {
  const plans = await prisma.subscriptionPlan.findMany({ orderBy: { sortOrder: 'asc' } });
  return toPlain(plans);
}

export async function updateBusinessSubscription(
  businessId: string,
  input: {
    planId?: string;
    months?: number;
    currentPeriodEnd?: string;
    status?: string;
    customMonthlyPrice?: number | null;
    customPriceNote?: string | null;
  },
  adminUserId?: string,
) {
  const business = await prisma.business.findUnique({ where: { id: businessId } });
  if (!business) throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found');
  const existing = await prisma.subscription.findUnique({ where: { businessId } });
  const plan = input.planId
    ? await prisma.subscriptionPlan.findUnique({ where: { id: input.planId } })
    : null;
  if (input.planId && !plan) throw new ApiError(404, 'PLAN_NOT_FOUND', 'Subscription plan not found');
  const now = new Date();
  const months = input.months != null ? Math.max(1, Math.min(120, Number(input.months))) : undefined;
  let subscription;
  if (!existing) {
    if (!plan) throw new ApiError(400, 'PLAN_REQUIRED', 'Choose a plan for this business');
    const end = input.currentPeriodEnd
      ? new Date(input.currentPeriodEnd)
      : new Date(now.getTime() + (months ?? 1) * 30 * 24 * 60 * 60 * 1000);
    subscription = await prisma.subscription.create({
      data: {
        businessId,
        planId: plan.id,
        status: input.status ?? 'ACTIVE',
        currentPeriodStart: now,
        currentPeriodEnd: end,
        graceDays: plan.graceDays,
        customMonthlyPrice: input.customMonthlyPrice ?? undefined,
        customPriceNote: input.customPriceNote ?? undefined,
      },
      include: { plan: true },
    });
  } else {
    const data: Record<string, unknown> = {};
    if (plan) {
      data.planId = plan.id;
      data.graceDays = plan.graceDays;
    }
    if (input.status !== undefined) data.status = input.status;
    if (months && !input.currentPeriodEnd) {
      const base = existing.currentPeriodEnd.getTime() > now.getTime() ? existing.currentPeriodEnd : now;
      data.currentPeriodEnd = new Date(base.getTime() + months * 30 * 24 * 60 * 60 * 1000);
    }
    if (input.currentPeriodEnd !== undefined) data.currentPeriodEnd = new Date(input.currentPeriodEnd);
    if (input.customMonthlyPrice !== undefined) {
      data.customMonthlyPrice = input.customMonthlyPrice === null ? null : Number(input.customMonthlyPrice);
    }
    if (input.customPriceNote !== undefined) data.customPriceNote = input.customPriceNote;
    subscription = await prisma.subscription.update({
      where: { businessId },
      data: data as never,
      include: { plan: true },
    });
  }
  await prisma.auditLog.create({
    data: {
      businessId,
      userId: adminUserId ?? null,
      action: 'admin.subscription_update',
      entityType: 'Subscription',
      entityId: subscription.id,
      metadata: { input } as never,
    },
  }).catch(() => undefined);
  return toPlain(subscription);
}

export async function createManualPayment(
  businessId: string,
  input: {
    planId?: string;
    months?: number;
    amount?: number;
    method?: string;
    reference?: string;
    note?: string;
    currency?: string;
  },
  adminUserId?: string,
) {
  const business = await prisma.business.findUnique({ where: { id: businessId } });
  if (!business) throw new ApiError(404, 'BUSINESS_NOT_FOUND', 'Business not found');
  const existing = await prisma.subscription.findUnique({ where: { businessId } });
  const planId = input.planId || existing?.planId;
  if (!planId) throw new ApiError(400, 'PLAN_REQUIRED', 'Choose a plan for this payment');
  const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
  if (!plan) throw new ApiError(404, 'PLAN_NOT_FOUND', 'Subscription plan not found');
  const months = Math.max(1, Math.min(36, Number(input.months ?? 1)));
  const customPrice =
    existing && existing.planId === plan.id && existing.customMonthlyPrice != null
      ? Number(existing.customMonthlyPrice)
      : null;
  const amount =
    input.amount !== undefined && input.amount !== null
      ? roundMoney(Number(input.amount))
      : effectivePriceForMonths(plan, months, customPrice);
  if (amount < 0) throw new ApiError(400, 'INVALID_AMOUNT', 'Payment amount cannot be negative');
  const reference =
    input.reference?.trim() || `MAN-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const payment = await prisma.subscriptionPayment.create({
    data: {
      businessId,
      subscriptionId: existing?.id ?? null,
      planId: plan.id,
      amount,
      currency: input.currency || business.currency || 'RWF',
      months,
      provider: 'MANUAL',
      providerReference: reference,
      status: 'PENDING',
      method: input.method || 'CASH',
      rawResponse: { note: input.note ?? null, createdByUserId: adminUserId ?? null } as never,
    },
    include: { plan: true, business: { select: { id: true, name: true } } },
  });
  await prisma.auditLog.create({
    data: {
      businessId,
      userId: adminUserId ?? null,
      action: 'admin.manual_payment_create',
      entityType: 'SubscriptionPayment',
      entityId: payment.id,
      metadata: { amount, months, planId: plan.id, reference, method: payment.method } as never,
    },
  }).catch(() => undefined);
  return toPlain(payment);
}

export async function confirmManualPayment(
  paymentId: string,
  input: { message?: string; sendEmail?: boolean; sendWhatsApp?: boolean },
  adminUserId?: string,
) {
  const existing = await prisma.subscriptionPayment.findUnique({ where: { id: paymentId } });
  if (!existing) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
  if (existing.status === 'PAID') {
    const messaging = await sendSubscriptionPaymentMessage(paymentId, {
      message: input.message,
      sendEmail: input.sendEmail,
      sendWhatsApp: input.sendWhatsApp,
      createNotification: false,
    });
    const payment = await prisma.subscriptionPayment.findUnique({
      where: { id: paymentId },
      include: { plan: true, business: { select: { id: true, name: true } } },
    });
    return toPlain({ payment, messaging, alreadyPaid: true });
  }
  if (existing.status !== 'PENDING') {
    throw new ApiError(400, 'PAYMENT_NOT_PENDING', `Payment is ${existing.status} and cannot be confirmed`);
  }
  await prisma.$transaction(async (tx) => {
    await tx.subscriptionPayment.update({
      where: { id: paymentId },
      data: { status: 'PAID', paidAt: new Date() },
    });
    const subscription = await activateOrExtendSubscription(tx, {
      businessId: existing.businessId,
      planId: existing.planId,
      months: existing.months,
    });
    await tx.subscriptionPayment.update({
      where: { id: paymentId },
      data: { subscriptionId: subscription.id },
    });
    await tx.auditLog.create({
      data: {
        businessId: existing.businessId,
        userId: adminUserId ?? null,
        action: 'admin.manual_payment_confirm',
        entityType: 'SubscriptionPayment',
        entityId: paymentId,
        metadata: { amount: Number(existing.amount), months: existing.months } as never,
      },
    });
  });
  const messaging = await sendSubscriptionPaymentMessage(paymentId, {
    message: input.message,
    sendEmail: input.sendEmail,
    sendWhatsApp: input.sendWhatsApp,
    createNotification: true,
  });
  const payment = await prisma.subscriptionPayment.findUnique({
    where: { id: paymentId },
    include: { plan: true, business: { select: { id: true, name: true } } },
  });
  return toPlain({ payment, messaging });
}

export async function cancelManualPayment(paymentId: string, adminUserId?: string) {
  const existing = await prisma.subscriptionPayment.findUnique({ where: { id: paymentId } });
  if (!existing) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
  if (existing.status === 'PAID') throw new ApiError(400, 'ALREADY_PAID', 'A paid payment cannot be cancelled');
  await prisma.subscriptionPayment.update({ where: { id: paymentId }, data: { status: 'CANCELLED' } });
  await prisma.auditLog.create({
    data: {
      businessId: existing.businessId,
      userId: adminUserId ?? null,
      action: 'admin.manual_payment_cancel',
      entityType: 'SubscriptionPayment',
      entityId: paymentId,
      metadata: {} as never,
    },
  }).catch(() => undefined);
  return { ok: true };
}

export async function sendPaymentMessage(
  paymentId: string,
  input: { message?: string; sendEmail?: boolean; sendWhatsApp?: boolean },
) {
  return sendSubscriptionPaymentMessage(paymentId, {
    message: input.message,
    sendEmail: input.sendEmail,
    sendWhatsApp: input.sendWhatsApp,
    createNotification: false,
  });
}

export async function listAdminWhatsAppLogs() {
  const logs = await prisma.whatsAppLog.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  return toPlain(logs);
}
