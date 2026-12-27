import { describe, it, expect } from 'vitest';
import { initiatePayment, isBenixPayConfigured, verifyWebhookSignature } from '../services/benixpay.service.js';

describe('BenixPay adapter guards', () => {
  it('refuses to invent endpoints when not configured', async () => {
    if (isBenixPayConfigured()) return; // environment is configured; skip the guard test
    await expect(
      initiatePayment({
        reference: 'REF-1',
        amount: 1000,
        currency: 'RWF',
        description: 'Subscription',
      }),
    ).rejects.toMatchObject({ code: 'BENIXPAY_NOT_CONFIGURED' });
  });

  it('rejects webhook signatures that cannot be verified', () => {
    expect(verifyWebhookSignature('{"status":"PAID"}', undefined)).toBe(false);
    expect(verifyWebhookSignature('{"status":"PAID"}', 'deadbeef')).toBe(false);
  });
});
