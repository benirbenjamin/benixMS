import { describe, it, expect } from 'vitest';
import { aiToolSchemas } from '@benixms/shared';
import { buildToolDefinitions, executeTool, type AiToolContext } from '../ai/tools.service.js';

const ctx: AiToolContext = {
  businessId: 'biz_1',
  businessName: 'Test Shop',
  currency: 'RWF',
  language: 'en',
  userId: 'user_1',
  role: 'CASHIER',
  customPermissions: [],
  conversationId: 'conv_1',
  onDraft: () => undefined,
};

describe('AI tool definitions and permission enforcement', () => {
  it('builds a JSON-schema definition for every tool', () => {
    const defs = buildToolDefinitions();
    expect(defs.map((d) => d.function.name).sort()).toEqual(Object.keys(aiToolSchemas).sort());
    for (const d of defs) {
      expect(d.function.description.length).toBeGreaterThan(0);
      expect(d.function.parameters).toBeTruthy();
      expect((d.function.parameters as { type?: string }).type).toBe('object');
    }
  });

  it('rejects a cashier trying to create a purchase draft (permission enforced)', async () => {
    const res = await executeTool(ctx, 'create_purchase_draft', {
      items: [{ productName: 'Sugar', quantity: 1, unitCost: 100 }],
    });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/permission/i);
  });

  it('rejects a stock manager asking for customer debts (no customer.view)', async () => {
    const res = await executeTool({ ...ctx, role: 'STOCK_MANAGER' }, 'get_customer_debts', {});
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/permission/i);
  });

  it('validates arguments before touching data', async () => {
    const res = await executeTool(ctx, 'create_sale_draft', { items: [] });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/invalid arguments/i);
  });

  it('returns an error for unknown tools', async () => {
    const res = await executeTool(ctx, 'drop_database' as never, {});
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/unknown tool/i);
  });

  it('denies accountant from recording a sale draft', async () => {
    const res = await executeTool(
      { ...ctx, role: 'ACCOUNTANT' },
      'create_sale_draft',
      { items: [{ productName: 'Rice', quantity: 1 }] },
    );
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/permission/i);
  });
});
