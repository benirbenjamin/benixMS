/**
 * Convert Prisma Decimal values to plain numbers for JSON responses (and strip
 * internal keys). Keeps dates as Date so JSON serializes them to ISO strings.
 */
export function toPlain(value: unknown): any {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map(toPlain);
  if (typeof value === 'object') {
    const anyVal = value as any;
    if (typeof anyVal.toNumber === 'function' && typeof anyVal.toFixed === 'function') {
      return anyVal.toNumber();
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith('_')) continue;
      out[k] = toPlain(v);
    }
    return out;
  }
  return value;
}
