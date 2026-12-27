import { Decimal } from 'decimal.js';

export { Decimal };
export type MoneyInput = number | string | Decimal;

export function D(value: MoneyInput): Decimal {
  return value instanceof Decimal ? value : new Decimal(value ?? 0);
}

/** Round a monetary amount to `dp` decimal places using half-up rounding. */
export function roundMoney(value: MoneyInput, dp = 2): number {
  return D(value).toDecimalPlaces(dp, Decimal.ROUND_HALF_UP).toNumber();
}

/** Unit costs are kept to 4 decimal places so weighted averages stay accurate. */
export function roundCost(value: MoneyInput): number {
  return roundMoney(value, 4);
}

export interface CurrencyMeta {
  code: string;
  symbol: string;
  name: string;
  decimals: number;
}

export const CURRENCIES: CurrencyMeta[] = [
  { code: 'RWF', symbol: 'FRW', name: 'Rwandan Franc', decimals: 0 },
  { code: 'USD', symbol: '$', name: 'US Dollar', decimals: 2 },
  { code: 'EUR', symbol: '€', name: 'Euro', decimals: 2 },
  { code: 'GBP', symbol: '£', name: 'British Pound', decimals: 2 },
  { code: 'KES', symbol: 'KSh', name: 'Kenyan Shilling', decimals: 2 },
  { code: 'UGX', symbol: 'USh', name: 'Ugandan Shilling', decimals: 0 },
  { code: 'TZS', symbol: 'TSh', name: 'Tanzanian Shilling', decimals: 0 },
  { code: 'NGN', symbol: '₦', name: 'Nigerian Naira', decimals: 2 },
  { code: 'ZAR', symbol: 'R', name: 'South African Rand', decimals: 2 },
  { code: 'XAF', symbol: 'FCFA', name: 'Central African CFA Franc', decimals: 0 },
];

export function getCurrency(code: string): CurrencyMeta {
  return CURRENCIES.find((c) => c.code === code.toUpperCase()) ?? CURRENCIES[0]!;
}

export interface FormatMoneyOptions {
  /** Override decimal places; defaults to the currency's precision. */
  decimals?: number;
  /** Hide the currency code suffix (number only). */
  hideCode?: boolean;
}

/** Formats an amount for display, e.g. 2500 RWF -> "2,500 RWF". */
export function formatMoney(amount: MoneyInput, currencyCode = 'RWF', opts: FormatMoneyOptions = {}): string {
  const meta = getCurrency(currencyCode);
  const decimals = opts.decimals ?? meta.decimals;
  const value = roundMoney(amount, decimals);
  const num = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
  return opts.hideCode ? num : `${num} ${meta.code}`;
}

export function formatPercent(value: number, dp = 1): string {
  return `${roundMoney(value, dp)}%`;
}

export function sumMoney(values: MoneyInput[]): number {
  return roundMoney(values.reduce<Decimal>((acc, v) => acc.plus(D(v)), new Decimal(0)));
}
