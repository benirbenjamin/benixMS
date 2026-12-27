import { describe, it, expect } from 'vitest';
import {
  lineTotal,
  saleTotals,
  weightedAverageCost,
  costOfGoodsSold,
  grossProfit,
  netProfit,
  profitMarginPercent,
  inventoryValue,
  landedUnitCosts,
  purchaseTotals,
} from './finance.js';

describe('finance calculations', () => {
  it('computes line totals and sale totals with discounts', () => {
    expect(lineTotal(2500, 1)).toBe(2500);
    expect(lineTotal(1200, 3, 100)).toBe(3500);
    const totals = saleTotals(
      [
        { unitPrice: 2500, quantity: 2, discount: 200 },
        { unitPrice: 1500, quantity: 1 },
      ],
      100,
    );
    expect(totals.subtotal).toBe(6500);
    expect(totals.totalDiscount).toBe(300);
    expect(totals.grandTotal).toBe(6200);
  });

  it('computes gross profit from price and cost (prompt example 1500 vs 1200)', () => {
    // Purchase 1,200; sell 1,500 -> gross profit 300
    expect(grossProfit(1500, 1200)).toBe(300);
    expect(costOfGoodsSold(5, 1200)).toBe(6000);
  });

  it('updates weighted average cost across purchases with varying prices', () => {
    // 10 units @ 1200 then buy 30 units @ 1000 -> (12000 + 30000) / 40 = 1050
    expect(weightedAverageCost(10, 1200, 30, 1000)).toBe(1050);
    // Extra costs (transport) are included in inventory value
    // (0 + 40 * 1000 + 4000) / 40 = 1100
    expect(weightedAverageCost(0, 0, 40, 1000, 4000)).toBe(1100);
    // Buying into an empty product sets its cost
    expect(weightedAverageCost(0, 0, 50, 2000)).toBe(2000);
  });

  it('computes net profit and margins', () => {
    expect(netProfit(grossProfit(100000, 70000), 10000)).toBe(20000);
    expect(profitMarginPercent(30000, 100000)).toBe(30);
    expect(profitMarginPercent(100, 0)).toBe(0);
  });

  it('values inventory at average cost', () => {
    expect(inventoryValue(40, 1050)).toBe(42000);
  });

  it('allocates purchase overheads proportionally to line value', () => {
    const lines = [
      { quantity: 10, unitCost: 1000 }, // value 10000
      { quantity: 10, unitCost: 3000 }, // value 30000
    ];
    const result = landedUnitCosts(lines, 4000); // total value 40000
    expect(result[0]!.allocatedExtra).toBe(1000);
    expect(result[1]!.allocatedExtra).toBe(3000);
    // line 1: (10000 + 1000) / 10 = 1100
    expect(result[0]!.landedUnitCost).toBe(1100);
    // line 2: (30000 + 3000) / 10 = 3300
    expect(result[1]!.landedUnitCost).toBe(3300);
  });

  it('computes purchase totals with extra costs', () => {
    const t = purchaseTotals([{ quantity: 40, unitCost: 1000 }], 5000);
    expect(t.itemsSubtotal).toBe(40000);
    expect(t.extraCosts).toBe(5000);
    expect(t.totalCost).toBe(45000);
  });

  it('does not let a sale total go negative', () => {
    const t = saleTotals([{ unitPrice: 100, quantity: 1, discount: 500 }]);
    expect(t.grandTotal).toBe(0);
  });
});
