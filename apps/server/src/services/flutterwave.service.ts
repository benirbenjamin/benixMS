import { config } from '../config.js';
import { requestJson } from '../lib/http-client.js';
import { ApiError } from '../lib/errors.js';
import { logger } from '../logger.js';

/**
 * Flutterwave Standard Payment adapter (v3 API).
 * Docs: https://developer.flutterwave.com/docs/collecting-payments/standard
 * - Initiate: POST {base}/payments  -> { status, data: { link } }
 * - Verify by reference: GET {base}/transactions/verify_by_reference?tx_ref=...
 * - Verify by id: GET {base}/transactions/:id/verify
 * Payments are verified live with Flutterwave; no webhook hash secret is required in the app.
 */

export function isFlutterwaveConfigured(): boolean {
  return Boolean(config.flutterwave.secretKey && config.flutterwave.baseUrl);
}

export interface FlutterwaveInitiateInput {
  reference: string;
  amount: number;
  currency: string;
  description?: string;
  callbackUrl?: string;
  customerEmail?: string;
  customerName?: string;
  customerPhone?: string;
  meta?: Record<string, unknown>;
}

export interface FlutterwaveInitiateResult {
  reference: string;
  status: string;
  checkoutUrl: string;
  raw: unknown;
}

function headers(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.flutterwave.secretKey}`,
  };
}

/** Valid Flutterwave payment options for the currencies BenixMS supports. */
export function paymentOptionsForCurrency(currency: string): string {
  const code = currency.toUpperCase();
  const options = new Set<string>(['card', 'banktransfer']);
  if (code === 'RWF') options.add('mobilemoneyrwanda');
  if (code === 'UGX') options.add('mobilemoneyuganda');
  if (code === 'NGN') options.add('ussd');
  if (code === 'KES') options.add('mpesa');
  return Array.from(options).join(',');
}

function extractErrorMessage(raw: any, fallback: string): string {
  const errors = Array.isArray(raw?.errors)
    ? raw.errors
        .map((e: any) => (typeof e === 'string' ? e : e?.message ?? e?.error ?? JSON.stringify(e)))
        .filter(Boolean)
        .join('; ')
    : '';
  const base =
    raw?.message ??
    raw?.error?.message ??
    raw?.data?.message ??
    raw?.error ??
    fallback;
  return errors ? `${base}: ${errors}` : String(base);
}

/** Flutterwave requires an international phone number on the customer object. */
function normalizePhone(raw: string | undefined | null): string {
  let digits = String(raw ?? '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (!digits) return '250788000000';
  if (digits.startsWith('0')) return `250${digits.slice(1)}`;
  if (digits.length <= 9) return `250${digits}`;
  return digits;
}

async function callFlutterwave(
  url: string,
  init: { method?: string; body?: unknown },
  timeoutMs = 10000,
): Promise<{ status: number; raw: any; text: string }> {
  try {
    const res = await requestJson(url, {
      method: init.method ?? 'GET',
      headers: headers(),
      body: init.body,
      timeoutMs,
    });
    if (!res.raw && res.status >= 500) {
      throw new Error(`Flutterwave returned HTTP ${res.status} without JSON`);
    }
    return { status: res.status, raw: res.raw, text: res.text };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error';
    logger.warn({ err, url }, 'Flutterwave request failed');
    const timedOut = /timed out|timeout/i.test(message);
    // Avoid HTTP 502/504 here: Cloudflare/proxy layers may replace those with their own HTML page.
    throw new ApiError(
      timedOut ? 408 : 424,
      timedOut ? 'FLUTTERWAVE_TIMEOUT' : 'FLUTTERWAVE_UNREACHABLE',
      timedOut
        ? 'Flutterwave did not respond in time. Please try again in a moment.'
        : `Could not reach Flutterwave: ${message}`,
    );
  }
}

export async function initiatePayment(input: FlutterwaveInitiateInput): Promise<FlutterwaveInitiateResult> {
  if (!isFlutterwaveConfigured()) {
    throw new ApiError(
      503,
      'FLUTTERWAVE_NOT_CONFIGURED',
      'Flutterwave is not configured. Set FLUTTERWAVE_SECRET_KEY on the server.',
    );
  }
  const url = `${config.flutterwave.baseUrl.replace(/\/$/, '')}/payments`;
  const appBase =
    config.appUrl && config.appUrl.startsWith('http') && !config.appUrl.includes('localhost')
      ? config.appUrl.replace(/\/$/, '')
      : 'https://ms.benix.space';
  const configuredRedirect = config.flutterwave.redirectUrl?.replace(/\/$/, '');
  const redirectBase = configuredRedirect
    ? configuredRedirect.endsWith('/subscription')
      ? configuredRedirect
      : `${configuredRedirect}/subscription`
    : `${appBase}/subscription`;
  const redirectUrl =
    input.callbackUrl && !input.callbackUrl.includes('localhost')
      ? input.callbackUrl
      : `${redirectBase}${redirectBase.includes('?') ? '&' : '?'}reference=${encodeURIComponent(input.reference)}`;
  const body: Record<string, unknown> = {
    tx_ref: input.reference,
    // Flutterwave documents amount as a string in the Standard Payment payload.
    amount: String(input.amount),
    currency: input.currency.toUpperCase(),
    redirect_url: redirectUrl,
    payment_options: paymentOptionsForCurrency(input.currency),
    // Never trust an arbitrary env list; Flutterwave validates this field strictly.
    customer: {
      email: input.customerEmail || 'customer@benix.space',
      name: input.customerName || 'BenixMS customer',
      phonenumber: normalizePhone(input.customerPhone),
    },
    customizations: {
      title: 'BenixMS',
      description: input.description || 'BenixMS subscription',
      logo: `${appBase}/logo.svg`,
    },
    meta: input.meta ?? {},
  };
  const { status, raw } = await callFlutterwave(url, { method: 'POST', body });
  const data = (raw ?? {}) as Record<string, any>;
  if (status < 200 || status >= 300 || data.status !== 'success' || !data.data?.link) {
    logger.warn({ status, raw }, 'Flutterwave checkout failed');
    const message =
      status === 401
        ? 'Flutterwave rejected the secret key (401). Check FLUTTERWAVE_SECRET_KEY.'
        : extractErrorMessage(raw, `Flutterwave error ${status}`);
    throw new ApiError(400, 'FLUTTERWAVE_ERROR', message, { providerStatus: status, providerResponse: raw });
  }
  return {
    reference: input.reference,
    status: 'PENDING',
    checkoutUrl: String(data.data.link),
    raw,
  };
}

function mapPaid(status: string): boolean {
  const s = status.toUpperCase();
  return ['SUCCESS', 'SUCCESSFUL', 'COMPLETED', 'PAID'].includes(s);
}

export async function verifyPaymentByReference(
  reference: string,
): Promise<{ status: string; paid: boolean; raw: unknown }> {
  if (!isFlutterwaveConfigured()) {
    throw new ApiError(503, 'FLUTTERWAVE_NOT_CONFIGURED', 'Flutterwave is not configured');
  }
  const url = `${config.flutterwave.baseUrl.replace(/\/$/, '')}/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`;
  const { status, raw } = await callFlutterwave(url, { method: 'GET' });
  const data = (raw ?? {}) as Record<string, any>;
  if (status < 200 || status >= 300) {
    throw new ApiError(400, 'FLUTTERWAVE_ERROR', extractErrorMessage(raw, 'Failed to verify Flutterwave payment'), {
      providerStatus: status,
      providerResponse: raw,
    });
  }
  const txStatus = String(data?.data?.status ?? '').toUpperCase();
  return { status: txStatus || 'PENDING', paid: data?.status === 'success' && mapPaid(txStatus), raw };
}

export async function verifyPaymentById(
  transactionId: string | number,
): Promise<{ status: string; paid: boolean; raw: unknown }> {
  if (!isFlutterwaveConfigured()) {
    throw new ApiError(503, 'FLUTTERWAVE_NOT_CONFIGURED', 'Flutterwave is not configured');
  }
  const url = `${config.flutterwave.baseUrl.replace(/\/$/, '')}/transactions/${encodeURIComponent(String(transactionId))}/verify`;
  const { status, raw } = await callFlutterwave(url, { method: 'GET' });
  const data = (raw ?? {}) as Record<string, any>;
  if (status < 200 || status >= 300) {
    throw new ApiError(400, 'FLUTTERWAVE_ERROR', extractErrorMessage(raw, 'Failed to verify Flutterwave transaction'), {
      providerStatus: status,
      providerResponse: raw,
    });
  }
  const txStatus = String(data?.data?.status ?? '').toUpperCase();
  return { status: txStatus || 'PENDING', paid: data?.status === 'success' && mapPaid(txStatus), raw };
}
