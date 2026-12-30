import { describe, it, expect } from 'vitest';
import { effectivePriceForMonths, priceForMonths } from '../services/subscription.service.js';
import { normalizeWhatsAppPhone } from '../services/whatsapp.service.js';

describe('negotiated subscription pricing', () => {
  const plan = {
    monthlyPrice: 10000,
    quarterlyPrice: 27000,
    semiAnnualPrice: null,
    yearlyPrice: 100000,
  } as never;

  it('uses plan prices when no custom monthly price is set', () => {
    expect(priceForMonths(plan, 1)).toBe(10000);
    expect(priceForMonths(plan, 3)).toBe(27000);
    expect(effectivePriceForMonths(plan, 3, null)).toBe(27000);
    expect(effectivePriceForMonths(plan, 1, undefined)).toBe(10000);
  });

  it('uses the negotiated per-business monthly rate for any duration', () => {
    expect(effectivePriceForMonths(plan, 1, 8000)).toBe(8000);
    expect(effectivePriceForMonths(plan, 3, 8000)).toBe(24000);
    expect(effectivePriceForMonths(plan, 12, 7500)).toBe(90000);
  });
});

describe('WhatsApp phone normalization', () => {
  it('adds the default country code to local numbers', () => {
    expect(normalizeWhatsAppPhone('0788123456')).toBe('250788123456');
    expect(normalizeWhatsAppPhone('+250 788 123 456')).toBe('250788123456');
    expect(normalizeWhatsAppPhone('250788123456')).toBe('250788123456');
    expect(normalizeWhatsAppPhone('')).toBe('');
    expect(normalizeWhatsAppPhone(null)).toBe('');
  });
});
