import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { ApiError } from '../lib/errors.js';
import { logger } from '../logger.js';

/**
 * BenixPay gateway adapter.
 *
 * Official docs: https://www.benix.space/benixpay/docs
 *
 * - Checkout: POST {baseUrl}/api/v1/benixpay/checkout
 *   Authorization: Bearer <secret key>
 *   Body: order_reference, amount, currency, redirect_url, customer_email, customer_phone
 *   Response: success, transaction_id, checkout_url, order_reference, amount, currency, fee_breakdown, mode
 * - Webhook: header X-BenixPay-Signature: t=<timestamp>,v1=<hash>
 *   HMAC-SHA256(secret, `${timestamp}.${rawBody}`) hex digest.
 *   Event body: { event: 'payment.successful', data: { transaction_id, order_reference, amount } }
 */

export function isBenixPayConfigured(): boolean {
  const c = config.benixpay;
  return Boolean(c.baseUrl && c.apiKey && c.initiatePath);
}

export interface InitiatePaymentInput {
  reference: string;
  amount: number;
  currency: string;
  description?: string;
  callbackUrl?: string;
  customerEmail?: string;
  customerPhone?: string;
}

export interface InitiatePaymentResult {
  reference: string;
  transactionId?: string;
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

/** Create a hosted checkout session using the documented BenixPay v1 API. */
export async function initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
  if (!isBenixPayConfigured()) {
    throw new ApiError(
      503,
      'BENIXPAY_NOT_CONFIGURED',
      'BenixPay is not configured. Set BENIXPAY_API_KEY (and BENIXPAY_WEBHOOK_SECRET) on the server.',
    );
  }
  const url = `${config.benixpay.baseUrl.replace(/\/$/, '')}${config.benixpay.initiatePath}`;
  const body: Record<string, unknown> = {
    order_reference: input.reference,
    amount: input.amount,
    currency: input.currency,
    redirect_url: input.callbackUrl,
    customer_email: input.customerEmail,
  };
  if (input.customerPhone) body.customer_phone = input.customerPhone;

  const res = await fetch(url, { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) });
  const raw = await res.json().catch(() => null);
  const data = (raw ?? {}) as Record<string, any>;
  if (!res.ok || data.success === false) {
    logger.warn({ status: res.status, raw }, 'BenixPay checkout failed');
    throw new ApiError(
      502,
      'BENIXPAY_ERROR',
      data.error?.message ?? data.message ?? 'Failed to initiate payment with BenixPay',
      raw,
    );
  }
  const checkoutUrl = (data.checkout_url ?? data.payment_url ?? data.url) as string | undefined;
  if (!checkoutUrl) {
    logger.warn({ raw }, 'BenixPay checkout returned no checkout_url');
    throw new ApiError(502, 'BENIXPAY_ERROR', 'BenixPay did not return a checkout URL', raw);
  }
  return {
    reference: String(data.order_reference ?? input.reference),
    transactionId: data.transaction_id ? String(data.transaction_id) : undefined,
    status: String(data.status ?? 'PENDING'),
    checkoutUrl,
    raw,
  };
}

/**
 * Verify payment status with BenixPay when a verification endpoint is configured.
 * The documented v1 integration settles payments via signed webhooks, so without
 * BENIXPAY_VERIFY_PATH this simply reports PENDING and the webhook updates the DB.
 */
export async function verifyPayment(reference: string): Promise<{ status: string; paid: boolean; raw: unknown }> {
  if (!config.benixpay.verifyPath) {
    return { status: 'PENDING', paid: false, raw: null };
  }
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
  const payload = (raw ?? {}) as Record<string, any>;
  const data = (payload.data ?? payload) as Record<string, unknown>;
  const status = String(data?.status ?? payload.status ?? '').toUpperCase();
  const paid = ['PAID', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED'].includes(status);
  return { status: status || 'UNKNOWN', paid, raw };
}

/**
 * Verify an inbound webhook signature.
 * Official format: `t=<timestamp>,v1=<hex hmac>` with HMAC-SHA256 over `${t}.${rawBody}`.
 * A plain HMAC over the raw body is also accepted for compatibility.
 */
export function verifyWebhookSignature(rawBody: string, signature: string | undefined): boolean {
  const secret = config.benixpay.webhookSecret;
  if (!secret) return false;
  if (!signature) return false;

  const parts = new Map<string, string>();
  for (const part of signature.split(',')) {
    const idx = part.indexOf('=');
    if (idx > 0) parts.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
  }
  const timestamp = parts.get('t');
  const received = parts.get('v1') ?? parts.get('v0');

  let expected: string;
  let candidate: string;
  if (timestamp && received) {
    expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
    candidate = received.replace(/^sha256=/, '');
  } else {
    expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    candidate = signature.replace(/^sha256=/, '');
  }
  const a = Buffer.from(expected);
  const b = Buffer.from(candidate);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
