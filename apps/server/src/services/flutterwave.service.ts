import { config } from '../config.js';
import { ApiError } from '../lib/errors.js';
import { logger } from '../logger.js';

/**
 * Flutterwave Standard Payment adapter (v3 API).
 * Docs: https://developer.flutterwave.com/docs/collecting-payments/standard
 * - Initiate: POST {base}/payments  -> { status, data: { link } }
 * - Verify by reference: GET {base}/transactions/verify_by_reference?tx_ref=...
 * - Verify by id: GET {base}/transactions/:id/verify
 * - Webhook: header `verif-hash` must equal FLUTTERWAVE_WEBHOOK_HASH.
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

/** Never let an upstream provider hang a serverless function until the gateway times out. */
async function fetchFlutterwave(url: string, init: RequestInit, timeoutMs = 10000): Promise<{ res: Response; raw: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const raw = await res.json().catch(() => null);
    return { res, raw };
  } catch (err) {
    const aborted = err instanceof Error && (err.name === 'AbortError' || err.message.toLowerCase().includes('abort'));
    logger.warn({ err, url, aborted }, 'Flutterwave request failed');
    throw new ApiError(
      aborted ? 504 : 502,
      aborted ? 'FLUTTERWAVE_TIMEOUT' : 'FLUTTERWAVE_UNREACHABLE',
      aborted
        ? 'Flutterwave did not respond in time. Please try again in a moment.'
        : 'Could not reach Flutterwave. Please check your connection and try again.',
    );
  } finally {
    clearTimeout(timer);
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
  const body: Record<string, unknown> = {
    tx_ref: input.reference,
    amount: input.amount,
    currency: input.currency,
    redirect_url:
      input.callbackUrl ||
      config.flutterwave.redirectUrl ||
      `${config.appUrl}/subscription?reference=${encodeURIComponent(input.reference)}`,
    payment_options: config.flutterwave.paymentOptions,
    customer: {
      email: input.customerEmail || 'customer@benix.space',
      name: input.customerName || 'BenixMS customer',
      ...(input.customerPhone ? { phonenumber: input.customerPhone } : {}),
    },
    customizations: {
      title: 'BenixMS',
      description: input.description || 'BenixMS subscription',
    },
    meta: input.meta ?? {},
  };
  const { res, raw } = await fetchFlutterwave(url, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(body),
  });
  const data = (raw ?? {}) as Record<string, any>;
  if (!res.ok || data.status !== 'success' || !data.data?.link) {
    logger.warn({ status: res.status, raw }, 'Flutterwave checkout failed');
    const message =
      data?.message ||
      (res.status === 401 ? 'Flutterwave keys are invalid. Check FLUTTERWAVE_SECRET_KEY.' : 'Failed to initiate payment with Flutterwave');
    throw new ApiError(502, 'FLUTTERWAVE_ERROR', message);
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
  const { res, raw } = await fetchFlutterwave(url, { method: 'GET', headers: headers() });
  const data = (raw ?? {}) as Record<string, any>;
  if (!res.ok) {
    throw new ApiError(502, 'FLUTTERWAVE_ERROR', data?.message || 'Failed to verify Flutterwave payment');
  }
  const status = String(data?.data?.status ?? '').toUpperCase();
  return { status: status || 'PENDING', paid: data?.status === 'success' && mapPaid(status), raw };
}

export async function verifyPaymentById(
  transactionId: string | number,
): Promise<{ status: string; paid: boolean; raw: unknown }> {
  if (!isFlutterwaveConfigured()) {
    throw new ApiError(503, 'FLUTTERWAVE_NOT_CONFIGURED', 'Flutterwave is not configured');
  }
  const url = `${config.flutterwave.baseUrl.replace(/\/$/, '')}/transactions/${encodeURIComponent(String(transactionId))}/verify`;
  const { res, raw } = await fetchFlutterwave(url, { method: 'GET', headers: headers() });
  const data = (raw ?? {}) as Record<string, any>;
  if (!res.ok) {
    throw new ApiError(502, 'FLUTTERWAVE_ERROR', data?.message || 'Failed to verify Flutterwave transaction');
  }
  const status = String(data?.data?.status ?? '').toUpperCase();
  return { status: status || 'PENDING', paid: data?.status === 'success' && mapPaid(status), raw };
}

/** Flutterwave webhooks carry the configured secret hash in the `verif-hash` header. */
export function verifyWebhookHash(received: string | undefined): boolean {
  const expected = config.flutterwave.webhookHash;
  if (!expected) {
    logger.warn('FLUTTERWAVE_WEBHOOK_HASH is not set; webhook verification skipped');
    return true;
  }
  return Boolean(received) && received === expected;
}
