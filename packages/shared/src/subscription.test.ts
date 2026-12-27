import { describe, it, expect } from 'vitest';
import {
  computeAccess,
  signEntitlement,
  verifyEntitlement,
  checkLimit,
  syncIntervalStatus,
  type EntitlementClaims,
} from './subscription.js';

const NOW = new Date('2026-01-15T12:00:00Z');
const daysFromNow = (d: number) => new Date(NOW.getTime() + d * 24 * 60 * 60 * 1000).toISOString();

describe('subscription access and grace period', () => {
  it('is active before the period end', () => {
    const a = computeAccess(daysFromNow(10), NOW, 14);
    expect(a.state).toBe('active');
    expect(a.isBlocked).toBe(false);
    expect(a.daysRemainingInPeriod).toBe(10);
  });

  it('enters a 14-day grace period after expiry with full access', () => {
    const a = computeAccess(daysFromNow(-3), NOW, 14);
    expect(a.state).toBe('grace');
    expect(a.isBlocked).toBe(false);
    expect(a.graceDaysLeft).toBe(11);
    expect(a.warningLevel).toBe('soft');
  });

  it('shows stronger warnings during days 11-14 of grace', () => {
    const a = computeAccess(daysFromNow(-12), NOW, 14);
    expect(a.state).toBe('grace_warning');
    expect(a.isBlocked).toBe(false);
    expect(a.graceDaysLeft).toBe(2);
    expect(a.warningLevel).toBe('strong');
  });

  it('blocks new transactions after the grace period but keeps data', () => {
    const a = computeAccess(daysFromNow(-20), NOW, 14);
    expect(a.state).toBe('expired');
    expect(a.isBlocked).toBe(true);
  });

  it('treats missing subscription as blocked', () => {
    const a = computeAccess(null, NOW, 14);
    expect(a.state).toBe('none');
    expect(a.isBlocked).toBe(true);
  });
});

describe('entitlements', () => {
  const secret = 'test-secret-value';
  const claims: EntitlementClaims = {
    businessId: 'biz_1',
    planId: 'plan_pro',
    planName: 'Pro',
    state: 'active',
    features: ['reports', 'ai'],
    limits: {
      maxProducts: 1000,
      maxEmployees: 10,
      maxBranches: 3,
      maxDevices: 5,
      aiRequestsPerMonth: 500,
      reportsAccess: true,
      advancedAnalytics: true,
      storageMb: 1024,
    },
    currentPeriodEnd: daysFromNow(30),
    graceDays: 14,
    issuedAt: NOW.toISOString(),
  };

  it('signs and verifies an entitlement', async () => {
    const token = await signEntitlement(claims, secret, 3600);
    const verified = await verifyEntitlement(token, secret);
    expect(verified?.businessId).toBe('biz_1');
    expect(verified?.planId).toBe('plan_pro');
    expect(verified?.limits.maxProducts).toBe(1000);
  });

  it('rejects tampered or wrongly-signed entitlements', async () => {
    const token = await signEntitlement(claims, secret, 3600);
    expect(await verifyEntitlement(token, 'wrong-secret')).toBeNull();
    expect(await verifyEntitlement(token.slice(0, -2) + 'xx', secret)).toBeNull();
  });
});

describe('plan limits and sync policy', () => {
  it('enforces plan limits', () => {
    expect(checkLimit(10, 9, 'Products').ok).toBe(true);
    expect(checkLimit(10, 10, 'Products').ok).toBe(false);
    expect(checkLimit(null, 99999, 'Products').ok).toBe(true);
  });

  it('warns and flags when the 2-day sync interval is exceeded', () => {
    const recent = syncIntervalStatus(daysFromNow(-1), NOW, 2);
    expect(recent.overdue).toBe(false);
    expect(recent.daysLeft).toBe(1);
    const stale = syncIntervalStatus(daysFromNow(-3), NOW, 2);
    expect(stale.overdue).toBe(true);
    expect(stale.daysLeft).toBe(0);
    expect(syncIntervalStatus(null, NOW, 2).overdue).toBe(true);
  });
});
