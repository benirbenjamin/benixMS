import { describe, it, expect } from 'vitest';
import { aiToolSchemas, aiToolDescriptions } from './ai-tools.js';

describe('AI tool schemas', () => {
  it('exposes a description for every tool', () => {
    for (const name of Object.keys(aiToolSchemas)) {
      expect(aiToolDescriptions[name as keyof typeof aiToolDescriptions]).toBeTruthy();
    }
  });

  it('validates a sale draft with quantities and prices', () => {
    const parsed = aiToolSchemas.create_sale_draft.safeParse({
      items: [{ productName: 'Rice ABC', quantity: 1, unitPrice: 2500 }],
      paymentMethod: 'CASH',
      amountPaid: 2500,
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects a sale draft with zero/negative quantity', () => {
    const parsed = aiToolSchemas.create_sale_draft.safeParse({
      items: [{ productName: 'Rice', quantity: -1 }],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects a purchase draft with negative unit cost', () => {
    const parsed = aiToolSchemas.create_purchase_draft.safeParse({
      items: [{ productName: 'Sugar', quantity: 5, unitCost: -10 }],
    });
    expect(parsed.success).toBe(false);
  });

  it('validates a customer payment draft', () => {
    const parsed = aiToolSchemas.create_payment_draft.safeParse({
      counterpartyType: 'customer',
      counterpartyName: 'Jean',
      amount: 50000,
    });
    expect(parsed.success).toBe(true);
  });

  it('requires a period enum to be valid for summaries', () => {
    expect(aiToolSchemas.get_sales_summary.safeParse({ period: 'this_month' }).success).toBe(true);
    expect(aiToolSchemas.get_sales_summary.safeParse({ period: 'not_a_period' }).success).toBe(false);
  });
});
