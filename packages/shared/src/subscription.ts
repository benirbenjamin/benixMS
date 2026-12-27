import { SignJWT, jwtVerify } from 'jose';
import { DEFAULT_GRACE_DAYS } from './constants.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PlanLimits {
  maxProducts: number | null;
  maxEmployees: number | null;
  maxBranches: number | null;
  maxDevices: number | null;
  aiRequestsPerMonth: number | null;
  reportsAccess: boolean;
  advancedAnalytics: boolean;
  storageMb: number | null;
}

export const UNLIMITED_LIMITS: PlanLimits = {
  maxProducts: null,
  maxEmployees: null,
  maxBranches: null,
  maxDevices: null,
  aiRequestsPerMonth: null,
  reportsAccess: true,
  advancedAnalytics: true,
  storageMb: null,
};

export type AccessState = 'active' | 'grace' | 'grace_warning' | 'expired' | 'none';
export type WarningLevel = 'none' | 'soft' | 'strong';

export interface AccessInfo {
  state: AccessState;
  isBlocked: boolean;
  daysRemainingInPeriod: number;
  graceDaysLeft: number;
  warningLevel: WarningLevel;
  message: string;
}

/**
 * Compute subscription access using an authoritative (server) `now`.
 * - Active: now <= periodEnd
 * - Grace: periodEnd < now <= periodEnd + graceDays (full access, renewal warnings)
 * - Expired: beyond grace (new transactions blocked, renewal still allowed)
 */
export function computeAccess(
  periodEnd: string | Date | null | undefined,
  now: Date = new Date(),
  graceDays: number = DEFAULT_GRACE_DAYS,
  status: string = 'active',
): AccessInfo {
  if (!periodEnd) {
    return {
      state: 'none',
      isBlocked: true,
      daysRemainingInPeriod: 0,
      graceDaysLeft: 0,
      warningLevel: 'strong',
      message: 'No active subscription.',
    };
  }
  const end = periodEnd instanceof Date ? periodEnd : new Date(periodEnd);
  const endMs = end.getTime();

  if (status === 'canceled' && now.getTime() > endMs) {
    // canceled plans fall through to expiry logic below
  }

  if (now.getTime() <= endMs) {
    const days = Math.ceil((endMs - now.getTime()) / DAY_MS);
    return {
      state: 'active',
      isBlocked: false,
      daysRemainingInPeriod: Math.max(0, days),
      graceDaysLeft: 0,
      warningLevel: 'none',
      message: 'Subscription is active.',
    };
  }

  const elapsedDays = (now.getTime() - endMs) / DAY_MS;
  if (elapsedDays <= graceDays) {
    const graceDaysLeft = Math.max(0, Math.ceil(graceDays - elapsedDays));
    const warning = graceDaysLeft <= 4;
    return {
      state: warning ? 'grace_warning' : 'grace',
      isBlocked: false,
      daysRemainingInPeriod: 0,
      graceDaysLeft,
      warningLevel: warning ? 'strong' : 'soft',
      message: warning
        ? `Subscription expired. ${graceDaysLeft} day(s) of grace period remaining before operations are restricted.`
        : `Subscription expired. You have ${graceDaysLeft} grace day(s) remaining. Please renew.`,
    };
  }

  return {
    state: 'expired',
    isBlocked: true,
    daysRemainingInPeriod: 0,
    graceDaysLeft: 0,
    warningLevel: 'strong',
    message: 'Subscription expired. New transactions are blocked until renewal.',
  };
}

export interface LimitCheck {
  ok: boolean;
  limit: number | null;
  current: number;
  reason?: string;
}

export function checkLimit(limit: number | null, current: number, label: string): LimitCheck {
  if (limit === null) return { ok: true, limit: null, current };
  const ok = current < limit;
  return {
    ok,
    limit,
    current,
    reason: ok ? undefined : `${label} limit reached (${current}/${limit}). Upgrade your plan.`,
  };
}

export interface EntitlementClaims {
  businessId: string;
  planId: string;
  planName?: string;
  state: AccessState;
  features: string[];
  limits: PlanLimits;
  currentPeriodEnd: string;
  graceDays: number;
  issuedAt: string;
}

function secretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

/** Issue a signed, short-lived subscription entitlement the client may verify offline. */
export async function signEntitlement(
  claims: EntitlementClaims,
  secret: string,
  ttlSeconds = 24 * 60 * 60,
): Promise<string> {
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(secretKey(secret));
}

export async function verifyEntitlement(
  token: string,
  secret: string,
): Promise<EntitlementClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(secret), { algorithms: ['HS256'] });
    const p = payload as unknown as EntitlementClaims;
    if (!p || typeof p.businessId !== 'string' || typeof p.currentPeriodEnd !== 'string') return null;
    return p;
  } catch {
    return null;
  }
}

/** Days remaining before the sync interval policy is exceeded. */
export function syncIntervalStatus(lastSyncAt: string | Date | null, now: Date, maxIntervalDays: number) {
  if (!lastSyncAt) return { overdue: true, daysSince: null as number | null, daysLeft: 0 };
  const last = lastSyncAt instanceof Date ? lastSyncAt : new Date(lastSyncAt);
  const daysSince = (now.getTime() - last.getTime()) / DAY_MS;
  return {
    overdue: daysSince > maxIntervalDays,
    daysSince,
    daysLeft: Math.max(0, Math.ceil(maxIntervalDays - daysSince)),
  };
}
