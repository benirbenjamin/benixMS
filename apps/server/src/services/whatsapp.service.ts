import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { logger } from '../logger.js';

export interface WhatsAppSendInput {
  to: string | null | undefined;
  message: string;
  businessId?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
  /** Force a plain text message even when a template is configured. */
  useText?: boolean;
}

export interface WhatsAppSendResult {
  sent: boolean;
  skipped?: string;
  status: 'SENT' | 'FAILED' | 'SKIPPED';
  providerId?: string;
  error?: string;
}

export function isWhatsAppConfigured(): boolean {
  return Boolean(config.whatsapp.accessToken && config.whatsapp.phoneNumberId);
}

/**
 * Convert local phone numbers (e.g. 0788123456) into international WhatsApp
 * format using the configured default country code (default Rwanda 250).
 */
export function normalizeWhatsAppPhone(raw: string | null | undefined): string {
  if (!raw) return '';
  let digits = String(raw).replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('00')) digits = digits.slice(2);
  const cc = config.whatsapp.defaultCountryCode.replace(/\D/g, '');
  if (!digits) return '';
  if (cc && digits.startsWith(cc)) return digits;
  if (digits.startsWith('0')) return `${cc}${digits.slice(1)}`;
  if (digits.length <= 9) return `${cc}${digits}`;
  return digits;
}

async function logWhatsApp(entry: {
  businessId?: string | null;
  toPhone: string;
  message: string;
  status: string;
  providerId?: string | null;
  error?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
}) {
  try {
    await prisma.whatsAppLog.create({
      data: {
        businessId: entry.businessId ?? undefined,
        toPhone: entry.toPhone,
        message: entry.message.slice(0, 4000),
        status: entry.status,
        providerId: entry.providerId ?? undefined,
        error: entry.error ? entry.error.slice(0, 1000) : undefined,
        relatedType: entry.relatedType ?? undefined,
        relatedId: entry.relatedId ?? undefined,
      },
    });
  } catch (err) {
    logger.warn({ err }, 'Failed to record WhatsApp log');
  }
}

/**
 * Send a WhatsApp message through the Meta WhatsApp Cloud API.
 * Uses an approved template when WHATSAPP_TEMPLATE_NAME is set, otherwise a
 * plain text message (valid inside the 24-hour customer service window).
 */
export async function sendWhatsAppMessage(input: WhatsAppSendInput): Promise<WhatsAppSendResult> {
  const to = normalizeWhatsAppPhone(input.to);
  if (!to) {
    return { sent: false, status: 'SKIPPED', skipped: 'No phone number' };
  }
  if (!isWhatsAppConfigured()) {
    return { sent: false, status: 'SKIPPED', skipped: 'WhatsApp is not configured' };
  }
  const url = `https://graph.facebook.com/${config.whatsapp.apiVersion}/${config.whatsapp.phoneNumberId}/messages`;
  const messageText = input.message.slice(0, 4000);
  const useTemplate = Boolean(config.whatsapp.templateName) && !input.useText;
  const payload = useTemplate
    ? {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: config.whatsapp.templateName,
          language: { code: config.whatsapp.templateLanguage },
          components: [
            {
              type: 'body',
              parameters: [{ type: 'text', text: messageText.slice(0, 1024) }],
            },
          ],
        },
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: { preview_url: false, body: messageText },
      };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.whatsapp.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as {
      messages?: { id?: string }[];
      error?: { message?: string; code?: number };
    };
    if (!res.ok) {
      const error = json?.error?.message ?? `WhatsApp API error (${res.status})`;
      await logWhatsApp({
        businessId: input.businessId,
        toPhone: to,
        message: messageText,
        status: 'FAILED',
        error,
        relatedType: input.relatedType,
        relatedId: input.relatedId,
      });
      logger.warn({ status: res.status, error, to }, 'WhatsApp send failed');
      return { sent: false, status: 'FAILED', error };
    }
    const providerId = json.messages?.[0]?.id;
    await logWhatsApp({
      businessId: input.businessId,
      toPhone: to,
      message: messageText,
      status: 'SENT',
      providerId,
      relatedType: input.relatedType,
      relatedId: input.relatedId,
    });
    return { sent: true, status: 'SENT', providerId };
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Unknown WhatsApp error';
    await logWhatsApp({
      businessId: input.businessId,
      toPhone: to,
      message: messageText,
      status: 'FAILED',
      error,
      relatedType: input.relatedType,
      relatedId: input.relatedId,
    });
    logger.warn({ err, to }, 'WhatsApp send error');
    return { sent: false, status: 'FAILED', error };
  }
}

/** Send to the phone number registered on a business, best effort. */
export async function sendBusinessWhatsApp(input: {
  businessId: string;
  message: string;
  relatedType?: string;
  relatedId?: string;
  useText?: boolean;
}): Promise<WhatsAppSendResult> {
  const business = await prisma.business.findUnique({
    where: { id: input.businessId },
    select: { phone: true },
  });
  return sendWhatsAppMessage({
    to: business?.phone,
    message: input.message,
    businessId: input.businessId,
    relatedType: input.relatedType,
    relatedId: input.relatedId,
    useText: input.useText,
  });
}

/** Verify the X-Hub-Signature-256 header Meta sends for webhook POSTs. */
export function verifyWhatsAppSignature(rawBody: string, signature: string | undefined): boolean {
  const secret = config.whatsapp.appSecret;
  if (!secret) return true;
  if (!signature || !signature.startsWith('sha256=')) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
