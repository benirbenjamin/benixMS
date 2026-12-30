import { describe, it, expect } from 'vitest';
import {
  buildPurchaseCostAnalytics,
  computeCorrectedProductCost,
  computePurchaseAverage,
  costSaleLineFifo,
  costSaleLineWeightedAverage,
  summarizeSaleCosts,
} from '../services/costing.js';

describe('progressive inventory costing', () => {
  it('Test 1: different purchase prices preserve batches and compute weighted average', () => {
    const first = computePurchaseAverage({
      previousQty: 0,
      previousAvgCost: 0,
      previousStockStatus: 'known',
      previousCostStatus: 'confirmed',
      incomingQty: 20,
      incomingUnitCost: 30000,
      incomingCostStatus: 'confirmed',
    });
    expect(first).toMatchObject({ qty: 20, stockStatus: 'known', avgCost: 30000, costStatus: 'confirmed' });

    const second = computePurchaseAverage({
      previousQty: first.qty,
      previousAvgCost: first.avgCost,
      previousStockStatus: first.stockStatus,
      previousCostStatus: first.costStatus,
      incomingQty: 30,
      incomingUnitCost: 34000,
      incomingCostStatus: 'confirmed',
    });
    expect(second).toMatchObject({ qty: 50, stockStatus: 'known', avgCost: 32400, costStatus: 'confirmed' });
  });

  it('Test 2: sale after multiple purchases preserves cost basis and confirmed profit', () => {
    const cost = costSaleLineWeightedAverage(
      { weightedAvgCost: 32400, costStatus: 'confirmed' },
      5,
    );
    expect(cost).toMatchObject({ costStatus: 'confirmed', cogs: 162000, costAvailable: true });
    const sale = summarizeSaleCosts([{ lineTotal: 200000, cogs: cost.cogs, costStatus: cost.costStatus }]);
    expect(sale).toMatchObject({
      total: 200000,
      confirmedRevenue: 200000,
      confirmedCogs: 162000,
      confirmedGrossProfit: 38000,
      costStatus: 'confirmed',
      profitCompleteness: 'complete',
    });
  });

  it('Test 3: unknown opening stock does not become exactly the received quantity', () => {
    const result = computePurchaseAverage({
      previousQty: 0,
      previousAvgCost: 0,
      previousStockStatus: 'not_counted',
      previousCostStatus: 'unknown',
      incomingQty: 20,
      incomingUnitCost: 30000,
      incomingCostStatus: 'confirmed',
    });
    expect(result).toMatchObject({
      qty: 20,
      stockStatus: 'partially_counted',
      costStatus: 'unknown',
      avgAvailable: false,
      avgCost: 0,
    });
  });

  it('Test 4: unknown purchase cost records revenue but never fabricates confirmed profit', () => {
    const cost = costSaleLineWeightedAverage({ weightedAvgCost: 0, costStatus: 'unknown' }, 2);
    expect(cost).toMatchObject({ costStatus: 'unknown', cogs: 0, costAvailable: false });
    const sale = summarizeSaleCosts([{ lineTotal: 10000, cogs: cost.cogs, costStatus: cost.costStatus }]);
    expect(sale).toMatchObject({
      total: 10000,
      confirmedRevenue: 0,
      unknownCostRevenue: 10000,
      confirmedCogs: 0,
      confirmedGrossProfit: 0,
      costStatus: 'unknown',
      profitCompleteness: 'incomplete',
    });
  });

  it('Test 5: mixed known and unknown costs calculate confirmed profit only for reliably costed sales', () => {
    const sale = summarizeSaleCosts([
      { lineTotal: 20000, cogs: 12000, costStatus: 'confirmed' }, // Rice
      { lineTotal: 10000, cogs: 0, costStatus: 'unknown' }, // Soap
      { lineTotal: 15000, cogs: 10000, costStatus: 'confirmed' }, // Cooking oil
    ]);
    expect(sale).toMatchObject({
      total: 45000,
      confirmedRevenue: 35000,
      unknownCostRevenue: 10000,
      confirmedCogs: 22000,
      confirmedGrossProfit: 13000,
      costStatus: 'unknown',
      profitCompleteness: 'incomplete',
    });
  });

  it('Scenario A/B: confirmed vs unknown profit examples', () => {
    const known = summarizeSaleCosts([{ lineTotal: 10000, cogs: 7000, costStatus: 'confirmed' }]);
    expect(known).toMatchObject({ confirmedRevenue: 10000, confirmedCogs: 7000, confirmedGrossProfit: 3000 });

    const unknown = summarizeSaleCosts([{ lineTotal: 10000, cogs: 0, costStatus: 'unknown' }]);
    expect(unknown.confirmedGrossProfit).toBe(0);
    expect(unknown.unknownCostRevenue).toBe(10000);
  });

  it('Scenario E: estimated costs are shown separately from confirmed profit', () => {
    const cost = costSaleLineWeightedAverage({ weightedAvgCost: 3000, costStatus: 'estimated' }, 2);
    expect(cost.costStatus).toBe('estimated');
    const sale = summarizeSaleCosts([{ lineTotal: 10000, cogs: cost.cogs, costStatus: cost.costStatus }]);
    expect(sale).toMatchObject({
      confirmedRevenue: 0,
      confirmedGrossProfit: 0,
      estimatedRevenue: 10000,
      estimatedCogs: 6000,
      estimatedGrossProfit: 4000,
      costStatus: 'estimated',
      profitCompleteness: 'estimated',
    });
  });

  it('Test 7: third purchase updates weighted average without rewriting history', () => {
    const afterSecond = { qty: 50, avgCost: 32400, costStatus: 'confirmed' as const };
    const third = computePurchaseAverage({
      previousQty: afterSecond.qty,
      previousAvgCost: afterSecond.avgCost,
      previousStockStatus: 'known',
      previousCostStatus: afterSecond.costStatus,
      incomingQty: 15,
      incomingUnitCost: 32000,
      incomingCostStatus: 'confirmed',
    });
    expect(third.qty).toBe(65);
    expect(third.costStatus).toBe('confirmed');
    expect(third.avgCost).toBeCloseTo(32307.69, 2);

    const analytics = buildPurchaseCostAnalytics(
      [
        { cost: 30000, quantity: 20, purchaseDate: '2026-01-01' },
        { cost: 34000, quantity: 30, purchaseDate: '2026-02-01' },
        { cost: 32000, quantity: 15, purchaseDate: '2026-03-01' },
      ],
      { sellingPrice: 40000, currency: 'RWF' },
    );
    expect(analytics.entries).toHaveLength(3);
    expect(analytics.previousCost).toBe(34000);
    expect(analytics.latestCost).toBe(32000);
    expect(analytics.highestCost).toBe(34000);
    expect(analytics.lowestCost).toBe(30000);
    expect(analytics.totalQuantityPurchased).toBe(65);
    expect(analytics.totalMoneySpent).toBe(2100000);
    expect(analytics.averageCost).toBeCloseTo(32307.69, 2);
  });

  it('purchase price increase explains cost change and margin impact', () => {
    const analytics = buildPurchaseCostAnalytics(
      [
        { cost: 30000, quantity: 20, purchaseDate: '2026-01-01' },
        { cost: 34000, quantity: 30, purchaseDate: '2026-02-01', supplierName: 'Supplier A' },
      ],
      { sellingPrice: 40000, currency: 'RWF' },
    );
    expect(analytics.insight).toContain('up 4000 RWF');
    expect(analytics.marginImpact?.previousMarginPercent).toBe(25);
    expect(analytics.marginImpact?.latestMarginPercent).toBe(15);
    expect(analytics.marginImpact?.marginChangePercent).toBe(-10);
    expect(analytics.suppliers.some((s) => s.supplierName === 'Supplier A')).toBe(true);
  });

  it('Test 8: out of stock is confirmed zero and new receipt becomes known stock', () => {
    const result = computePurchaseAverage({
      previousQty: 0,
      previousAvgCost: 0,
      previousStockStatus: 'out_of_stock',
      previousCostStatus: 'unknown',
      incomingQty: 10,
      incomingUnitCost: 2500,
      incomingCostStatus: 'confirmed',
    });
    expect(result).toMatchObject({ qty: 10, stockStatus: 'known', avgCost: 2500, costStatus: 'confirmed' });
  });

  it('does not blend previous known cost with incoming unknown cost', () => {
    const result = computePurchaseAverage({
      previousQty: 10,
      previousAvgCost: 1000,
      previousStockStatus: 'known',
      previousCostStatus: 'confirmed',
      incomingQty: 5,
      incomingUnitCost: 0,
      incomingCostStatus: 'unknown',
    });
    expect(result).toMatchObject({ qty: 15, costStatus: 'unknown', avgCost: 0, avgAvailable: false });
  });

  it('Test 6: cost entered later establishes product cost and allows sale recalculation', () => {
    const corrected = computeCorrectedProductCost({
      stockStatus: 'known',
      unitCost: 2000,
      costStatus: 'confirmed',
      correctingPurchaseBatch: false,
      batches: [],
    });
    expect(corrected).toEqual({ weightedAvgCost: 2000, costStatus: 'confirmed', averageReliable: true });

    const recalculatedSale = summarizeSaleCosts([{ lineTotal: 10000, cogs: 2 * 2000, costStatus: 'confirmed' }]);
    expect(recalculatedSale).toMatchObject({
      confirmedRevenue: 10000,
      confirmedCogs: 4000,
      confirmedGrossProfit: 6000,
      profitCompleteness: 'complete',
    });
  });

  it('Test 6b: batch cost correction re-averages remaining batches only', () => {
    const corrected = computeCorrectedProductCost({
      stockStatus: 'known',
      unitCost: 36000,
      costStatus: 'confirmed',
      correctingPurchaseBatch: true,
      batches: [
        { remainingQuantity: 20, landedUnitCost: 30000, costStatus: 'confirmed' },
        { remainingQuantity: 30, landedUnitCost: 36000, costStatus: 'confirmed' },
      ],
    });
    expect(corrected.costStatus).toBe('confirmed');
    expect(corrected.weightedAvgCost).toBeCloseTo(33600, 2);
  });

  it('cost correction never invents an average when stock or batch quantity is unknown', () => {
    const unknownStock = computeCorrectedProductCost({
      stockStatus: 'not_counted',
      unitCost: 2000,
      costStatus: 'confirmed',
      correctingPurchaseBatch: false,
      batches: [],
    });
    expect(unknownStock).toMatchObject({ weightedAvgCost: 0, costStatus: 'unknown', averageReliable: false });

    const unknownBatch = computeCorrectedProductCost({
      stockStatus: 'known',
      unitCost: 2000,
      costStatus: 'confirmed',
      correctingPurchaseBatch: true,
      batches: [{ remainingQuantity: null, landedUnitCost: 2000, costStatus: 'confirmed' }],
    });
    expect(unknownBatch).toMatchObject({ weightedAvgCost: 0, costStatus: 'unknown', averageReliable: false });
  });

  it('FIFO consumes oldest batches first and flags incomplete batches', () => {
    const result = costSaleLineFifo(25, [
      { id: 'b1', remainingQuantity: 20, landedUnitCost: 30000, costStatus: 'confirmed', purchaseDate: '2026-01-01' },
      { id: 'b2', remainingQuantity: 30, landedUnitCost: 34000, costStatus: 'confirmed', purchaseDate: '2026-02-01' },
    ]);
    expect(result).toMatchObject({ costStatus: 'confirmed', cogs: 770000, shortage: 0 });
    expect(result.consumed).toEqual([
      { batchId: 'b1', quantity: 20, unitCost: 30000 },
      { batchId: 'b2', quantity: 5, unitCost: 34000 },
    ]);

    const incomplete = costSaleLineFifo(40, [
      { id: 'b1', remainingQuantity: 20, landedUnitCost: 30000, costStatus: 'confirmed' },
      { id: 'b2', remainingQuantity: 30, landedUnitCost: 34000, costStatus: 'unknown' },
    ]);
    expect(incomplete.costStatus).toBe('unknown');
    expect(incomplete.costAvailable).toBe(false);

    const shortage = costSaleLineFifo(5, [
      { id: 'b1', remainingQuantity: 2, landedUnitCost: 1000, costStatus: 'confirmed' },
    ]);
    expect(shortage.costStatus).toBe('unknown');
    expect(shortage.shortage).toBe(3);
  });
});
