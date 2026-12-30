import {
  computeAccess,
  roundMoney,
  signEntitlement,
  type AccessInfo,
  type PlanLimits,
} from '@benixms/shared';
import type { Subscription, SubscriptionPlan } from '@prisma/client';
import { config } from '../config.js';
import { prisma, type DbClient, type TxClient } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { sendSubscriptionPaymentMessage } from './billing-message.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const TRIAL_DAYS = 14;

export interface SubscriptionState {
  subscription: Subscription | null;
  plan: SubscriptionPlan | null;
  access: AccessInfo;
  limits: PlanLimits | null;
  entitlementToken: string | null;
}

export async function getSubscriptionState(
  businessId: string,
  client: DbClient = prisma,
): Promise<SubscriptionState> {
  const sub = await client.subscription.findUnique({
    where: { businessId },
    include: { plan: true },
  });
  if (!sub || !sub.plan) {
    return {
      subscription: null,
      plan: null,
      access: computeAccess(null, new Date(), config.policy.graceDays),
      limits: null,
      entitlementToken: null,
    };
  }
  const now = new Date();
  const access = computeAccess(sub.currentPeriodEnd, now, sub.graceDays ?? config.policy.graceDays, sub.status);
  const limits = sub.plan.limits as unknown as PlanLimits;
  const entitlementToken = await signEntitlement(
    {
      businessId,
      planId: sub.planId,
      planName: sub.plan.name,
      state: access.state,
      features: sub.plan.features,
      limits,
      currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
      graceDays: sub.graceDays,
      issuedAt: now.toISOString(),
    },
    config.entitlementSecret,
  );
  return { subscription: sub, plan: sub.plan, access, limits, entitlementToken };
}

/** Throws if the subscription is past its grace period (new transactions blocked). */
export async function assertWritable(businessId: string): Promise<SubscriptionState> {
  const state = await getSubscriptionState(businessId);
  if (state.access.isBlocked) {
    throw new ApiError(
      402,
      'SUBSCRIPTION_EXPIRED',
      `${state.access.message} Renew your subscription to continue.`,
      { access: state.access },
    );
  }
  return state;
}

export async function createTrialSubscription(businessId: string, client: DbClient = prisma) {
  const plan = await client.subscriptionPlan.findFirst({
    where: { isActive: true },
    orderBy: { sortOrder: 'asc' },
  });
  if (!plan) return null;
  const now = new Date();
  const periodEnd = new Date(now.getTime() + TRIAL_DAYS * DAY_MS);
  return client.subscription.create({
    data: {
      businessId,
      planId: plan.id,
      status: 'ACTIVE',
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      graceDays: plan.graceDays ?? config.policy.graceDays,
    },
  });
}

export function priceForMonths(plan: SubscriptionPlan, months: number): number {
  const monthly = Number(plan.monthlyPrice);
  let price: number;
  if (months === 3 && plan.quarterlyPrice != null) price = Number(plan.quarterlyPrice);
  else if (months === 6 && plan.semiAnnualPrice != null) price = Number(plan.semiAnnualPrice);
  else if (months === 12 && plan.yearlyPrice != null) price = Number(plan.yearlyPrice);
  else price = monthly * months;
  return Math.round(price * 100) / 100;
}

/**
 * Price for a business, honouring a negotiated per-month price set by an admin.
 * When customMonthlyPrice is set it replaces the plan's list price for every
 * duration (the negotiated monthly rate × months).
 */
export function effectivePriceForMonths(
  plan: SubscriptionPlan,
  months: number,
  customMonthlyPrice?: number | null,
): number {
  if (customMonthlyPrice !== null && customMonthlyPrice !== undefined && Number.isFinite(Number(customMonthlyPrice))) {
    return roundMoney(Number(customMonthlyPrice) * months);
  }
  return priceForMonths(plan, months);
}

/**
 * Activate or extend a subscription after a verified payment. Extends from the
 * later of `now` and the current period end so early renewals are not lost.
 */
export async function activateOrExtendSubscription(
  tx: TxClient,
  input: { businessId: string; planId: string; months: number },
) {
  const plan = await tx.subscriptionPlan.findUnique({ where: { id: input.planId } });
  if (!plan) throw new ApiError(404, 'PLAN_NOT_FOUND', 'Subscription plan not found');
  const now = new Date();
  const existing = await tx.subscription.findUnique({ where: { businessId: input.businessId } });
  const base =
    existing && existing.currentPeriodEnd.getTime() > now.getTime()
      ? existing.currentPeriodEnd
      : now;
  const newEnd = new Date(base.getTime() + input.months * 30 * DAY_MS);
  if (existing) {
    return tx.subscription.update({
      where: { businessId: input.businessId },
      data: {
        planId: input.planId,
        status: 'ACTIVE',
        currentPeriodStart: existing.currentPeriodEnd.getTime() > now.getTime() ? existing.currentPeriodStart : now,
        currentPeriodEnd: newEnd,
        graceDays: plan.graceDays,
      },
    });
  }
  return tx.subscription.create({
    data: {
      businessId: input.businessId,
      planId: input.planId,
      status: 'ACTIVE',
      currentPeriodStart: now,
      currentPeriodEnd: newEnd,
      graceDays: plan.graceDays,
    },
  });
}

export async function findSubscriptionPayment(businessId: string, reference: string, client: DbClient = prisma) {
  return client.subscriptionPayment.findFirst({
    where: {
      businessId,
      OR: [{ providerReference: reference }, { id: reference }],
    },
    include: { plan: true },
  });
}

/**
 * Mark a verified payment as PAID and activate/extend the subscription.
 * Idempotent: calling twice with the same reference does not double-extend.
 */
export async function completeSubscriptionPayment(reference: string, raw?: unknown) {
  let newlyPaidId: string | null = null;
  const payment = await prisma.$transaction(async (tx) => {
    const payment = await tx.subscriptionPayment.findUnique({ where: { providerReference: reference } });
    if (!payment) return null;
    if (payment.status === 'PAID') return payment;
    await tx.subscriptionPayment.update({
      where: { id: payment.id },
      data: { status: 'PAID', paidAt: new Date(), rawResponse: (raw ?? undefined) as never },
    });
    await activateOrExtendSubscription(tx, {
      businessId: payment.businessId,
      planId: payment.planId,
      months: payment.months,
    });
    newlyPaidId = payment.id;
    return tx.subscriptionPayment.findUnique({ where: { id: payment.id } });
  });
  if (newlyPaidId) {
    // Best effort: never fail payment settlement because a notification channel is down.
    await sendSubscriptionPaymentMessage(newlyPaidId, { createNotification: true }).catch(() => undefined);
  }
  return payment;
}

export async function listPublicPlans(client: DbClient = prisma) {
  return client.subscriptionPlan.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: 'asc' },
  });
}
