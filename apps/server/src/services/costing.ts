import { D, roundCost, roundMoney, type CostStatus } from '@benixms/shared';

export type StockStatus = 'not_counted' | 'partially_counted' | 'known' | 'out_of_stock';

export function isKnownStockStatus(status: string | null | undefined): boolean {
  return status === 'known' || status === 'out_of_stock';
}

export function mergeCostStatus(...statuses: (string | null | undefined)[]): CostStatus {
  let result: CostStatus = 'confirmed';
  for (const raw of statuses) {
    if (raw === 'unknown') return 'unknown';
    if (raw === 'estimated') result = 'estimated';
  }
  return result;
}

export function normalizeCostStatus(status: string | null | undefined): CostStatus {
  if (status === 'confirmed' || status === 'estimated' || status === 'unknown') return status;
  return 'unknown';
}

export function normalizeStockStatus(status: string | null | undefined): StockStatus {
  if (
    status === 'not_counted' ||
    status === 'partially_counted' ||
    status === 'known' ||
    status === 'out_of_stock'
  ) {
    return status;
  }
  return 'known';
}

export interface PurchaseAverageInput {
  previousQty: number;
  previousAvgCost: number;
  previousStockStatus: StockStatus;
  previousCostStatus: CostStatus;
  incomingQty: number;
  /** Landed/base unit cost including allocated purchase overheads. */
  incomingUnitCost: number;
  incomingCostStatus?: CostStatus;
}

export interface PurchaseAverageResult {
  qty: number;
  stockStatus: StockStatus;
  avgCost: number;
  costStatus: CostStatus;
  avgAvailable: boolean;
}

/**
 * Update tracked quantity, stock status and weighted average cost after receiving stock.
 * Never blends unknown opening stock or unknown cost into a misleading average.
 */
export function computePurchaseAverage(input: PurchaseAverageInput): PurchaseAverageResult {
  const incomingStatus = normalizeCostStatus(input.incomingCostStatus ?? 'confirmed');
  const prevStatus = normalizeStockStatus(input.previousStockStatus);
  const prevCostStatus = normalizeCostStatus(input.previousCostStatus);
  const incomingQty = Math.max(0, Number(input.incomingQty) || 0);
  const incomingCost = Math.max(0, Number(input.incomingUnitCost) || 0);

  if (prevStatus === 'known') {
    const prevQty = Math.max(0, Number(input.previousQty) || 0);
    const qty = roundMoney(prevQty + incomingQty);
    if (prevQty <= 0) {
      if (incomingQty <= 0) {
        return { qty: 0, stockStatus: 'known', avgCost: 0, costStatus: 'confirmed', avgAvailable: false };
      }
      if (incomingStatus === 'unknown') {
        return { qty, stockStatus: 'known', avgCost: 0, costStatus: 'unknown', avgAvailable: false };
      }
      return { qty, stockStatus: 'known', avgCost: roundCost(incomingCost), costStatus: incomingStatus, avgAvailable: true };
    }
    if (prevCostStatus === 'unknown' || incomingStatus === 'unknown') {
      return { qty, stockStatus: 'known', avgCost: 0, costStatus: 'unknown', avgAvailable: false };
    }
    const totalValue = D(prevQty).times(D(input.previousAvgCost)).plus(D(incomingQty).times(D(incomingCost)));
    const avg = roundCost(totalValue.div(D(qty)));
    return {
      qty,
      stockStatus: 'known',
      avgCost: avg,
      costStatus: mergeCostStatus(prevCostStatus, incomingStatus),
      avgAvailable: true,
    };
  }

  if (prevStatus === 'out_of_stock') {
    // Out of stock means previous quantity is confirmed zero, so the new batch defines cost.
    const qty = roundMoney(incomingQty);
    if (qty <= 0) {
      return { qty: 0, stockStatus: 'out_of_stock', avgCost: 0, costStatus: 'unknown', avgAvailable: false };
    }
    if (incomingStatus === 'unknown') {
      return { qty, stockStatus: 'known', avgCost: 0, costStatus: 'unknown', avgAvailable: false };
    }
    return { qty, stockStatus: 'known', avgCost: roundCost(incomingCost), costStatus: incomingStatus, avgAvailable: true };
  }

  // not_counted / partially_counted: opening stock (or its cost) is unknown.
  const trackedQty = roundMoney(Math.max(0, Number(input.previousQty) || 0) + incomingQty);
  return {
    qty: trackedQty,
    stockStatus: 'partially_counted',
    avgCost: 0,
    costStatus: 'unknown',
    avgAvailable: false,
  };
}

export interface CorrectedCostBatch {
  remainingQuantity: number | null;
  landedUnitCost: number | null | undefined;
  costStatus: string | null | undefined;
}

export interface CorrectedProductCostInput {
  stockStatus: string | null | undefined;
  unitCost: number;
  costStatus: CostStatus;
  /** True when a specific purchase batch was corrected rather than the product cost in general. */
  correctingPurchaseBatch: boolean;
  batches: CorrectedCostBatch[];
}

export interface CorrectedProductCostResult {
  weightedAvgCost: number;
  costStatus: CostStatus;
  averageReliable: boolean;
}

/**
 * Decide the product-level weighted average cost after a cost correction.
 * A direct product cost correction is trusted when stock quantity is known;
 * batch corrections are re-averaged from the remaining batches, and anything
 * with unknown quantity/cost stays marked unknown rather than misleading.
 */
export function computeCorrectedProductCost(input: CorrectedProductCostInput): CorrectedProductCostResult {
  const stockKnown = input.stockStatus === 'known' || input.stockStatus === 'out_of_stock';
  if (!stockKnown) {
    return { weightedAvgCost: 0, costStatus: 'unknown', averageReliable: false };
  }
  if (!input.correctingPurchaseBatch) {
    if (input.costStatus === 'unknown') {
      return { weightedAvgCost: 0, costStatus: 'unknown', averageReliable: false };
    }
    return {
      weightedAvgCost: roundCost(Number(input.unitCost) || 0),
      costStatus: input.costStatus,
      averageReliable: true,
    };
  }

  const hasUnknownRemaining = input.batches.some((b) => b.remainingQuantity === null);
  const remaining = input.batches.filter((b) => b.remainingQuantity !== null);
  const totalQty = remaining.reduce((a, b) => a + Number(b.remainingQuantity), 0);
  const hasUnknownCost = remaining.some((b) => normalizeCostStatus(b.costStatus) === 'unknown');
  if (hasUnknownRemaining || hasUnknownCost || totalQty <= 0 || input.costStatus === 'unknown') {
    return { weightedAvgCost: 0, costStatus: 'unknown', averageReliable: false };
  }
  const totalValue = remaining.reduce(
    (a, b) => a + Number(b.remainingQuantity) * Number(b.landedUnitCost || 0),
    0,
  );
  return {
    weightedAvgCost: roundCost(totalValue / totalQty),
    costStatus: remaining.some((b) => normalizeCostStatus(b.costStatus) === 'estimated') ? 'estimated' : 'confirmed',
    averageReliable: true,
  };
}

export interface SaleCostResult {
  unitCost: number;
  cogs: number;
  costStatus: CostStatus;
  costAvailable: boolean;
}

/** Cost a sale line using the product's weighted average cost (or preserve unknown). */
export function costSaleLineWeightedAverage(
  product: { weightedAvgCost: unknown; costStatus?: string | null },
  baseQuantity: number,
): SaleCostResult {
  const status = normalizeCostStatus(product.costStatus);
  if (status === 'unknown') {
    return { unitCost: 0, cogs: 0, costStatus: 'unknown', costAvailable: false };
  }
  const unitCost = roundCost(Number(product.weightedAvgCost) || 0);
  const cogs = roundMoney(D(baseQuantity).times(D(unitCost)));
  return { unitCost, cogs, costStatus: status, costAvailable: true };
}

export interface FifoBatch {
  id: string;
  remainingQuantity: number | null;
  landedUnitCost: number;
  costStatus?: string | null;
  purchaseDate?: Date | string | null;
}

export interface FifoCostResult extends SaleCostResult {
  consumed: { batchId: string; quantity: number; unitCost: number }[];
  shortage: number;
}

/** Cost a sale line using oldest available purchase batches. */
export function costSaleLineFifo(quantity: number, batches: FifoBatch[]): FifoCostResult {
  const needed = Math.max(0, Number(quantity) || 0);
  if (needed <= 0) {
    return { unitCost: 0, cogs: 0, costStatus: 'confirmed', costAvailable: true, consumed: [], shortage: 0 };
  }
  const sorted = [...batches]
    .filter((b) => Number(b.remainingQuantity ?? 0) > 0)
    .sort((a, b) => {
      const ta = a.purchaseDate ? new Date(a.purchaseDate).getTime() : 0;
      const tb = b.purchaseDate ? new Date(b.purchaseDate).getTime() : 0;
      return ta - tb;
    });

  let remaining = needed;
  let totalCost = 0;
  let costStatus: CostStatus = 'confirmed';
  const consumed: { batchId: string; quantity: number; unitCost: number }[] = [];
  for (const batch of sorted) {
    if (remaining <= 0) break;
    const available = Number(batch.remainingQuantity ?? 0);
    const take = Math.min(available, remaining);
    if (take <= 0) continue;
    const batchStatus = normalizeCostStatus(batch.costStatus ?? 'confirmed');
    const unitCost = Number(batch.landedUnitCost) || 0;
    consumed.push({ batchId: batch.id, quantity: take, unitCost });
    if (batchStatus === 'confirmed' && costStatus !== 'unknown') {
      totalCost += D(take).times(D(unitCost)).toNumber();
    } else if (batchStatus === 'estimated' && costStatus === 'confirmed') {
      costStatus = 'estimated';
      totalCost += D(take).times(D(unitCost)).toNumber();
    } else if (batchStatus === 'unknown') {
      costStatus = 'unknown';
    } else if (batchStatus === 'estimated' && costStatus === 'estimated') {
      totalCost += D(take).times(D(unitCost)).toNumber();
    }
    remaining = roundMoney(remaining - take);
  }

  if (remaining > 0) {
    return {
      unitCost: 0,
      cogs: 0,
      costStatus: 'unknown',
      costAvailable: false,
      consumed,
      shortage: remaining,
    };
  }
  if (costStatus === 'unknown') {
    return { unitCost: 0, cogs: 0, costStatus: 'unknown', costAvailable: false, consumed, shortage: 0 };
  }
  const cogs = roundMoney(totalCost);
  return {
    unitCost: needed > 0 ? roundCost(cogs / needed) : 0,
    cogs,
    costStatus,
    costAvailable: true,
    consumed,
    shortage: 0,
  };
}

export interface CostedSaleLine {
  lineTotal: number;
  cogs?: number;
  costStatus?: string | null;
}

export interface SaleCostSummary {
  subtotal: number;
  total: number;
  confirmedRevenue: number;
  estimatedRevenue: number;
  unknownCostRevenue: number;
  confirmedCogs: number;
  estimatedCogs: number;
  confirmedGrossProfit: number;
  estimatedGrossProfit: number;
  knownCogs: number;
  knownGrossProfit: number;
  costStatus: CostStatus;
  profitCompleteness: 'complete' | 'estimated' | 'incomplete';
  unknownCostLineCount: number;
  estimatedCostLineCount: number;
}

/** Split a sale into confirmed, estimated and unknown-cost portions without inventing profit. */
export function summarizeSaleCosts(lines: CostedSaleLine[], extraDiscount = 0): SaleCostSummary {
  const subtotal = roundMoney(lines.reduce((a, l) => a + (Number(l.lineTotal) || 0), 0));
  const discount = roundMoney(Math.max(0, Number(extraDiscount) || 0));
  const total = roundMoney(Math.max(0, subtotal - discount));
  const factor = subtotal > 0 ? total / subtotal : 0;

  let confirmedRevenue = 0;
  let estimatedRevenue = 0;
  let unknownCostRevenue = 0;
  let confirmedCogs = 0;
  let estimatedCogs = 0;
  let unknownCostLineCount = 0;
  let estimatedCostLineCount = 0;

  for (const line of lines) {
    const status = normalizeCostStatus(line.costStatus ?? 'confirmed');
    const netRevenue = roundMoney((Number(line.lineTotal) || 0) * factor);
    const cogs = roundMoney(Number(line.cogs) || 0);
    if (status === 'unknown') {
      unknownCostRevenue = roundMoney(unknownCostRevenue + netRevenue);
      unknownCostLineCount++;
    } else if (status === 'estimated') {
      estimatedRevenue = roundMoney(estimatedRevenue + netRevenue);
      estimatedCogs = roundMoney(estimatedCogs + cogs);
      estimatedCostLineCount++;
    } else {
      confirmedRevenue = roundMoney(confirmedRevenue + netRevenue);
      confirmedCogs = roundMoney(confirmedCogs + cogs);
    }
  }

  const confirmedGrossProfit = roundMoney(confirmedRevenue - confirmedCogs);
  const estimatedGrossProfit = roundMoney(estimatedRevenue - estimatedCogs);
  const costStatus: CostStatus =
    unknownCostLineCount > 0 ? 'unknown' : estimatedCostLineCount > 0 ? 'estimated' : 'confirmed';

  return {
    subtotal,
    total,
    confirmedRevenue,
    estimatedRevenue,
    unknownCostRevenue,
    confirmedCogs,
    estimatedCogs,
    confirmedGrossProfit,
    estimatedGrossProfit,
    knownCogs: roundMoney(confirmedCogs + estimatedCogs),
    knownGrossProfit: roundMoney(confirmedGrossProfit + estimatedGrossProfit),
    costStatus,
    profitCompleteness: costStatus === 'confirmed' ? 'complete' : costStatus === 'estimated' ? 'estimated' : 'incomplete',
    unknownCostLineCount,
    estimatedCostLineCount,
  };
}

export interface PurchaseCostHistoryEntry {
  cost: number;
  quantity: number;
  purchaseDate: Date | string;
  supplierId?: string | null;
  supplierName?: string | null;
  costStatus?: string | null;
  purchaseId?: string | null;
  purchaseItemId?: string | null;
}

export interface PurchaseCostAnalytics {
  entries: (PurchaseCostHistoryEntry & { cost: number; costStatus: CostStatus })[];
  previousCost: number | null;
  latestCost: number | null;
  highestCost: number | null;
  lowestCost: number | null;
  averageCost: number | null;
  averageCostStatus: CostStatus;
  averageCostReliable: boolean;
  totalQuantityPurchased: number;
  totalMoneySpent: number;
  totalMoneySpentKnown: boolean;
  changes: { from: number; to: number; change: number; changePercent: number | null; date: string }[];
  suppliers: { supplierId: string | null; supplierName: string; quantity: number; spent: number; averageCost: number | null }[];
  marginImpact: {
    sellingPrice: number;
    previousMarginPercent: number | null;
    latestMarginPercent: number | null;
    marginChangePercent: number | null;
  } | null;
  insight: string;
}

/** Build purchase price history analytics and human-readable insights for a product. */
export function buildPurchaseCostAnalytics(
  rawEntries: PurchaseCostHistoryEntry[],
  opts: { sellingPrice?: number; currency?: string } = {},
): PurchaseCostAnalytics {
  const currency = opts.currency ? ` ${opts.currency}` : '';
  const entries = [...rawEntries]
    .map((e) => ({ ...e, cost: Number(e.cost) || 0, costStatus: normalizeCostStatus(e.costStatus ?? 'confirmed') }))
    .sort((a, b) => new Date(a.purchaseDate).getTime() - new Date(b.purchaseDate).getTime());

  const knownEntries = entries.filter((e) => e.costStatus !== 'unknown');
  const hasUnknown = entries.some((e) => e.costStatus === 'unknown');
  const hasEstimated = entries.some((e) => e.costStatus === 'estimated');

  const totalQuantityPurchased = roundMoney(entries.reduce((a, e) => a + (Number(e.quantity) || 0), 0));
  const totalMoneySpent = roundMoney(
    knownEntries.reduce((a, e) => a + D(Number(e.quantity) || 0).times(D(e.cost)).toNumber(), 0),
  );
  const knownQty = knownEntries.reduce((a, e) => a + (Number(e.quantity) || 0), 0);
  const averageCost = knownQty > 0 ? roundCost(D(totalMoneySpent).div(D(knownQty))) : null;
  const averageCostStatus: CostStatus = hasUnknown ? 'unknown' : hasEstimated ? 'estimated' : 'confirmed';

  const costs = knownEntries.map((e) => e.cost);
  const latest = costs.length ? costs[costs.length - 1] : null;
  const previous = costs.length > 1 ? costs[costs.length - 2] : null;
  const highest = costs.length ? Math.max(...costs) : null;
  const lowest = costs.length ? Math.min(...costs) : null;

  const changes: PurchaseCostAnalytics['changes'] = [];
  for (let i = 1; i < knownEntries.length; i++) {
    const from = knownEntries[i - 1].cost;
    const to = knownEntries[i].cost;
    changes.push({
      from,
      to,
      change: roundMoney(to - from),
      changePercent: from > 0 ? roundMoney(((to - from) / from) * 100) : null,
      date: new Date(knownEntries[i].purchaseDate).toISOString(),
    });
  }

  const supplierMap = new Map<string, { supplierId: string | null; supplierName: string; quantity: number; spent: number }>();
  for (const e of entries) {
    const key = e.supplierId ?? e.supplierName ?? '__unknown__';
    const cur = supplierMap.get(key) ?? {
      supplierId: e.supplierId ?? null,
      supplierName: e.supplierName ?? 'Unknown supplier',
      quantity: 0,
      spent: 0,
    };
    cur.quantity = roundMoney(cur.quantity + (Number(e.quantity) || 0));
    if (e.costStatus !== 'unknown') cur.spent = roundMoney(cur.spent + (Number(e.quantity) || 0) * e.cost);
    supplierMap.set(key, cur);
  }
  const suppliers = [...supplierMap.values()].map((s) => ({
    ...s,
    averageCost: s.quantity > 0 ? roundCost(s.spent / s.quantity) : null,
  }));

  let marginImpact: PurchaseCostAnalytics['marginImpact'] = null;
  if (opts.sellingPrice !== undefined && opts.sellingPrice > 0) {
    const sellingPrice = opts.sellingPrice;
    const marginAt = (cost: number | null) =>
      cost === null ? null : roundMoney(((sellingPrice - cost) / sellingPrice) * 100);
    const previousMarginPercent = marginAt(previous);
    const latestMarginPercent = marginAt(latest);
    marginImpact = {
      sellingPrice,
      previousMarginPercent,
      latestMarginPercent,
      marginChangePercent:
        previousMarginPercent !== null && latestMarginPercent !== null
          ? roundMoney(latestMarginPercent - previousMarginPercent)
          : null,
    };
  }

  let insight = 'No purchase history recorded yet.';
  if (latest !== null) {
    if (previous !== null) {
      const diff = roundMoney(latest - previous);
      if (diff > 0) {
        insight = `Latest purchase cost is ${latest}${currency}, up ${diff}${currency} from the previous ${previous}${currency}.`;
      } else if (diff < 0) {
        insight = `Latest purchase cost is ${latest}${currency}, down ${Math.abs(diff)}${currency} from the previous ${previous}${currency}.`;
      } else {
        insight = `Latest purchase cost is unchanged at ${latest}${currency}.`;
      }
      if (marginImpact?.marginChangePercent != null) {
        insight += ` Expected gross margin moved by ${marginImpact.marginChangePercent} percentage points.`;
      }
    } else {
      insight = `Only one purchase price recorded: ${latest}${currency}.`;
    }
  }
  if (hasUnknown) insight += ' Some purchase costs are unknown, so the average cost is incomplete.';

  return {
    entries,
    previousCost: previous,
    latestCost: latest,
    highestCost: highest,
    lowestCost: lowest,
    averageCost,
    averageCostStatus,
    averageCostReliable: averageCostStatus !== 'unknown',
    totalQuantityPurchased,
    totalMoneySpent,
    totalMoneySpentKnown: !hasUnknown,
    changes,
    suppliers,
    marginImpact,
    insight,
  };
}
