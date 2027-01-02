import { roundMoney } from '@benixms/shared';
import { config } from '../config.js';
import { ApiError } from '../lib/errors.js';
import { logger } from '../logger.js';

export const SUPPORTED_PAYMENT_CURRENCIES = [
  'RWF',
  'USD',
  'EUR',
  'GBP',
  'KES',
  'UGX',
  'TZS',
  'NGN',
  'GHS',
  'ZAR',
] as const;

interface RatesCacheEntry {
  base: string;
  rates: Record<string, number>;
  fetchedAt: number;
  updatedAt?: string;
}

const cache = new Map<string, RatesCacheEntry>();
let lastAttemptAt = 0;

export interface ExchangeQuote {
  baseAmount: number;
  baseCurrency: string;
  amount: number;
  currency: string;
  rate: number;
  updatedAt?: string;
}

/** Fetch live exchange rates from a free public API (default open.er-api.com). */
export async function getExchangeRates(base = config.billing.baseCurrency): Promise<{
  base: string;
  rates: Record<string, number>;
  updatedAt?: string;
}> {
  const baseCurrency = base.toUpperCase();
  const cached = cache.get(baseCurrency);
  const ttl = Math.max(1, config.exchangeRate.cacheMinutes) * 60 * 1000;
  if (cached && Date.now() - cached.fetchedAt < ttl) {
    return { base: cached.base, rates: cached.rates, updatedAt: cached.updatedAt };
  }
  if (Date.now() - lastAttemptAt < 5000 && cached) {
    return { base: cached.base, rates: cached.rates, updatedAt: cached.updatedAt };
  }
  lastAttemptAt = Date.now();
  const url = `${config.exchangeRate.apiUrl.replace(/\/$/, '')}/${encodeURIComponent(baseCurrency)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let res: Response;
    let json: unknown;
    try {
      res = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
      json = await res.json().catch(() => null);
    } finally {
      clearTimeout(timer);
    }
    const payload = json as {
      result?: string;
      rates?: Record<string, number>;
      time_last_update_utc?: string;
      error?: string;
    } | null;
    if (!res.ok || !payload?.rates || payload.result === 'error') {
      throw new Error(payload?.error ?? `Exchange rate provider error (${res.status})`);
    }
    const rates: Record<string, number> = {};
    for (const [code, rate] of Object.entries(payload.rates)) {
      if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) rates[code.toUpperCase()] = rate;
    }
    rates[baseCurrency] = 1;
    const entry: RatesCacheEntry = {
      base: baseCurrency,
      rates,
      fetchedAt: Date.now(),
      updatedAt: payload.time_last_update_utc,
    };
    cache.set(baseCurrency, entry);
    return { base: entry.base, rates: entry.rates, updatedAt: entry.updatedAt };
  } catch (err) {
    logger.warn({ err, url }, 'Live exchange rate request failed');
    if (cached) {
      return { base: cached.base, rates: cached.rates, updatedAt: cached.updatedAt };
    }
    throw new ApiError(
      502,
      'EXCHANGE_RATE_UNAVAILABLE',
      'Live currency conversion is temporarily unavailable. Please try again or pay in the default currency.',
    );
  }
}

export async function convertCurrency(amount: number, from: string, to: string): Promise<ExchangeQuote> {
  const baseCurrency = (from || config.billing.baseCurrency).toUpperCase();
  const currency = (to || baseCurrency).toUpperCase();
  const baseAmount = roundMoney(Number(amount) || 0);
  if (baseCurrency === currency) {
    return { baseAmount, baseCurrency, amount: baseAmount, currency, rate: 1 };
  }
  const { rates, updatedAt } = await getExchangeRates(baseCurrency);
  const rate = rates[currency];
  if (!rate) {
    throw new ApiError(400, 'UNSUPPORTED_CURRENCY', `Currency ${currency} is not supported for conversion`);
  }
  return {
    baseAmount,
    baseCurrency,
    amount: roundMoney(baseAmount * rate),
    currency,
    rate,
    updatedAt,
  };
}
