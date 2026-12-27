import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { ApiError } from '../lib/errors.js';
import { logger } from '../logger.js';

/**
 * BenixPay gateway adapter.
 *
 * IMPORTANT: The official BenixPay documentation (https://benix.space/docs/pay)
 * could not be read as static content during implementation, so NO endpoints,
 * request fields or auth headers are hard-coded here. All endpoint paths and
 * credentials come from environment configuration and must be confirmed against
 * the official documentation before use. Until configured, every call refuses
 * with BENIXPAY_NOT_CONFIGURED rather than guessing.
 *
 * Required env (see .env.example):
 *   BENIXPAY_BASE_URL, BENIXPAY_API_KEY, BENIXPAY_INITIATE_PATH,
 *   BENIXPAY_VERIFY_PATH, BENIXPAY_WEBHOOK_SECRET
 */

export function isBenixPayConfigured(): boolean {
  const c = config.benixpay;
  return Boolean(c.baseUrl && c.apiKey && c.initiatePath && c.verifyPath);
}

export interface InitiatePaymentInput {
  reference: string;
  amount: number;
  currency: string;
  description: string;
  callbackUrl?: string;
  customerEmail?: string;
}

export interface InitiatePaymentResult {
  reference: string;
  status: string;
  checkoutUrl?: string;
  raw: unknown;
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.benixpay.apiKey}`,
  };
  if (config.benixpay.apiSecret) headers['X-API-Secret'] = config.benixpay.apiSecret;
  return headers;
}

/** Initiate a payment. Request body maps to fields to be confirmed from official docs. */
export async function initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
  if (!isBenixPayConfigured()) {
    throw new ApiError(
      503,
      'BENIXPAY_NOT_CONFIGURED',
      'BenixPay is not configured. Add the official endpoints and credentials from https://benix.space/docs/pay.',
    );
  }
  const url = `${config.benixpay.baseUrl.replace(/\/$/, '')}${config.benixpay.initiatePath}`;
  const body = {
    reference: input.reference,
    amount: input.amount,
    currency: input.currency,
    description: input.description,
    callback_url: input.callbackUrl,
    customer_email: input.customerEmail,
  };
  const res = await fetch(url, { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) });
  const raw = await res.json().catch(() => null);
  if (!res.ok) {
    logger.warn({ status: res.status, raw }, 'BenixPay initiate failed');
    throw new ApiError(502, 'BENIXPAY_ERROR', 'Failed to initiate payment with BenixPay', raw);
  }
  const data = raw as Record<string, unknown> | null;
  return {
    reference: String(data?.reference ?? data?.payment_reference ?? input.reference),
    status: String(data?.status ?? 'PENDING'),
    checkoutUrl: (data?.checkout_url ?? data?.payment_url ?? data?.url) as string | undefined,
    raw,
  };
}

/** Verify payment status with BenixPay (server-side, never trust the client). */
export async function verifyPayment(reference: string): Promise<{ status: string; paid: boolean; raw: unknown }> {
  if (!isBenixPayConfigured()) {
    throw new ApiError(503, 'BENIXPAY_NOT_CONFIGURED', 'BenixPay is not configured');
  }
  const base = `${config.benixpay.baseUrl.replace(/\/$/, '')}${config.benixpay.verifyPath}`;
  const url = `${base}${base.includes('?') ? '&' : '?'}reference=${encodeURIComponent(reference)}`;
  const res = await fetch(url, { method: 'GET', headers: authHeaders() });
  const raw = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(502, 'BENIXPAY_ERROR', 'Failed to verify payment with BenixPay', raw);
  }
  const data = raw as Record<string, unknown> | null;
  const status = String(data?.status ?? '').toUpperCase();
  const paid = ['PAID', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED'].includes(status);
  return { status: status || 'UNKNOWN', paid, raw };
}

/** Verify an inbound webhook signature when a secret is configured. */
export function verifyWebhookSignature(rawBody: string, signature: string | undefined): boolean {
  const secret = config.benixpay.webhookSecret;
  if (!secret) return false;
  if (!signature) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature.replace(/^sha256=/, ''));
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
