import { D, roundCost, roundMoney, type MoneyInput } from './money.js';

export interface PricedLine {
  unitPrice: MoneyInput;
  quantity: MoneyInput;
  discount?: MoneyInput;
}

export interface SaleTotals {
  subtotal: number;
  totalDiscount: number;
  grandTotal: number;
}

/** Line total = unitPrice * quantity - discount, never negative. */
export function lineTotal(unitPrice: MoneyInput, quantity: MoneyInput, discount: MoneyInput = 0): number {
  const total = D(unitPrice).times(D(quantity)).minus(D(discount));
  return roundMoney(total.isNegative() ? 0 : total);
}

export function saleTotals(lines: PricedLine[], extraDiscount: MoneyInput = 0): SaleTotals {
  const subtotal = lines.reduce((acc, l) => acc.plus(D(lineTotal(l.unitPrice, l.quantity, 0))), D(0));
  const discounts = lines.reduce((acc, l) => acc.plus(D(l.discount ?? 0)), D(0)).plus(D(extraDiscount));
  const grand = subtotal.minus(discounts);
  return {
    subtotal: roundMoney(subtotal),
    totalDiscount: roundMoney(discounts),
    grandTotal: roundMoney(grand.isNegative() ? 0 : grand),
  };
}

/**
 * Weighted-average cost update (moving average).
 * newAvg = (oldQty*oldAvg + inQty*inUnitCost + allocatedExtraCost) / (oldQty + inQty)
 */
export function weightedAverageCost(
  oldQty: MoneyInput,
  oldAvgCost: MoneyInput,
  inQty: MoneyInput,
  inUnitCost: MoneyInput,
  extraCost: MoneyInput = 0,
): number {
  const oq = D(oldQty);
  const iq = D(inQty);
  const totalQty = oq.plus(iq);
  if (totalQty.lte(0)) return 0;
  const totalValue = oq.times(D(oldAvgCost)).plus(iq.times(D(inUnitCost))).plus(D(extraCost));
  return roundCost(totalValue.div(totalQty));
}

export function costOfGoodsSold(quantity: MoneyInput, avgUnitCost: MoneyInput): number {
  return roundMoney(D(quantity).times(D(avgUnitCost)));
}

export function grossProfit(revenue: MoneyInput, cogs: MoneyInput): number {
  return roundMoney(D(revenue).minus(D(cogs)));
}

export function netProfit(gross: MoneyInput, operatingExpenses: MoneyInput): number {
  return roundMoney(D(gross).minus(D(operatingExpenses)));
}

export function profitMarginPercent(profit: MoneyInput, revenue: MoneyInput): number {
  const rev = D(revenue);
  if (rev.lte(0)) return 0;
  return roundMoney(D(profit).div(rev).times(100), 2);
}

/** Value of stock on hand at weighted-average cost. */
export function inventoryValue(quantityOnHand: MoneyInput, avgUnitCost: MoneyInput): number {
  return roundMoney(D(quantityOnHand).times(D(avgUnitCost)));
}

export interface PurchaseLine {
  quantity: MoneyInput;
  unitCost: MoneyInput;
}

/**
 * Allocate purchase overheads (transport, other costs) across lines
 * proportionally to each line's value, then return the landed unit cost.
 */
export function landedUnitCosts(
  lines: PurchaseLine[],
  extraCosts: MoneyInput = 0,
): { lineValue: number; landedUnitCost: number; allocatedExtra: number }[] {
  const lineValues = lines.map((l) => D(l.unitCost).times(D(l.quantity)));
  const totalValue = lineValues.reduce((a, b) => a.plus(b), D(0));
  const extra = D(extraCosts);
  return lines.map((l, i) => {
    const value = lineValues[i]!;
    const share = totalValue.gt(0) ? extra.times(value).div(totalValue) : extra.div(Math.max(lines.length, 1));
    const allocated = roundMoney(share);
    const qty = D(l.quantity);
    const landed = qty.gt(0) ? value.plus(share).div(qty) : D(0);
    return {
      lineValue: roundMoney(value),
      landedUnitCost: roundCost(landed),
      allocatedExtra: allocated,
    };
  });
}

export interface PurchaseTotals {
  itemsSubtotal: number;
  extraCosts: number;
  totalCost: number;
}

export function purchaseTotals(lines: PurchaseLine[], extraCosts: MoneyInput = 0): PurchaseTotals {
  const subtotal = lines.reduce((acc, l) => acc.plus(D(l.unitCost).times(D(l.quantity))), D(0));
  const extra = D(extraCosts);
  return {
    itemsSubtotal: roundMoney(subtotal),
    extraCosts: roundMoney(extra),
    totalCost: roundMoney(subtotal.plus(extra)),
  };
}
