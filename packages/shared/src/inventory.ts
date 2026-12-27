import { D, Decimal, type MoneyInput } from './money.js';

/**
 * A conversion edge means: 1 `fromUnit` = `factor` `toUnit`.
 * e.g. { fromUnit: 'sack', toUnit: 'kg', factor: 25 }.
 */
export interface UnitConversion {
  fromUnit: string;
  toUnit: string;
  factor: MoneyInput;
}

/**
 * Convert a quantity between units using a set of conversion edges.
 * Resolves chained conversions (e.g. sack -> kg -> g) with BFS.
 * Returns null when no conversion path exists.
 */
export function convertQuantity(
  qty: MoneyInput,
  fromUnit: string,
  toUnit: string,
  conversions: UnitConversion[],
): number | null {
  const from = fromUnit.trim().toLowerCase();
  const to = toUnit.trim().toLowerCase();
  if (from === to) return D(qty).toNumber();

  type Edge = { unit: string; factor: Decimal };
  const graph = new Map<string, Edge[]>();
  const addEdge = (a: string, b: string, factor: Decimal) => {
    if (factor.lte(0)) return;
    const list = graph.get(a) ?? [];
    list.push({ unit: b, factor });
    graph.set(a, list);
  };

  for (const c of conversions) {
    const f = D(c.factor);
    if (f.lte(0)) continue;
    const a = c.fromUnit.trim().toLowerCase();
    const b = c.toUnit.trim().toLowerCase();
    addEdge(a, b, f);
    addEdge(b, a, D(1).div(f));
  }

  const visited = new Set<string>([from]);
  const queue: { unit: string; factor: Decimal }[] = [{ unit: from, factor: D(1) }];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.unit === to) {
      return D(qty).times(cur.factor).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toNumber();
    }
    for (const edge of graph.get(cur.unit) ?? []) {
      if (visited.has(edge.unit)) continue;
      visited.add(edge.unit);
      queue.push({ unit: edge.unit, factor: cur.factor.times(edge.factor) });
    }
  }
  return null;
}

export function canFulfil(
  stockOnHand: MoneyInput,
  requested: MoneyInput,
  allowNegativeStock = false,
): boolean {
  if (D(requested).lte(0)) return true;
  if (allowNegativeStock) return true;
  return D(stockOnHand).gte(D(requested));
}

export type StockLevel = 'out' | 'low' | 'ok';

export function stockLevel(qtyOnHand: MoneyInput, minStockLevel: MoneyInput = 0): StockLevel {
  const q = D(qtyOnHand);
  if (q.lte(0)) return 'out';
  if (q.lte(D(minStockLevel))) return 'low';
  return 'ok';
}

export function stockAfter(current: MoneyInput, delta: MoneyInput): number {
  return D(current).plus(D(delta)).toNumber();
}
