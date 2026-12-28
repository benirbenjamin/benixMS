import type { Language } from '@benixms/i18n';
import { prisma } from '../db.js';
import { logger } from '../logger.js';
import { isSmtpConfigured, sendMail } from './mailer.js';
import { renderTemplate } from './templates.js';

export interface QueueEmailInput {
  businessId?: string | null;
  to: string;
  template: string;
  language?: string;
  vars: Record<string, string | number | undefined>;
  businessName?: string;
  dedupeKey?: string;
  relatedType?: string;
  relatedId?: string;
  attachments?: { filename: string; contentBase64: string }[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email);
}

/** Queue an email for background delivery. Deduplicates by `dedupeKey` when given. */
export async function queueEmail(input: QueueEmailInput) {
  if (!isValidEmail(input.to)) {
    logger.warn({ to: input.to }, 'Skipping email with invalid recipient');
    return null;
  }
  if (input.dedupeKey) {
    const existing = await prisma.emailLog.findUnique({ where: { dedupeKey: input.dedupeKey } });
    if (existing) return existing;
  }
  const lang = (input.language ?? 'en') as Language;
  const rendered = renderTemplate(input.template, {
    language: lang,
    vars: input.vars,
    businessName: input.businessName,
  });
  const log = await prisma.emailLog.create({
    data: {
      businessId: input.businessId ?? undefined,
      toEmail: input.to,
      subject: rendered.subject,
      template: input.template,
      status: 'PENDING',
      dedupeKey: input.dedupeKey,
      relatedType: input.relatedType,
      relatedId: input.relatedId,
      html: rendered.html,
      attachments: (input.attachments ?? undefined) as never,
    },
  });
  // Serverless deployments have no background worker: try to deliver inline.
  if (process.env.VERCEL === '1' && isSmtpConfigured()) {
    try {
      await processEmailQueue(10);
    } catch {
      // Keep it queued for the cron job.
    }
  }
  return log;
}

export interface QueueResult {
  processed: number;
  sent: number;
  failed: number;
  skipped?: string;
}

const MAX_ATTEMPTS = 3;

/**
 * Deliver queued emails. Temporary failures are retried with exponential
 * backoff (1m, 2m, 4m...), capped at MAX_ATTEMPTS. Each log records attempts,
 * status and last error. If SMTP is not configured, nothing is sent and logs
 * stay PENDING so they can be delivered once SMTP is configured.
 */
export async function processEmailQueue(limit = 25): Promise<QueueResult> {
  if (!isSmtpConfigured()) {
    return { processed: 0, sent: 0, failed: 0, skipped: 'SMTP not configured' };
  }
  const candidates = await prisma.emailLog.findMany({
    where: { status: { in: ['PENDING', 'FAILED'] }, attempts: { lt: MAX_ATTEMPTS } },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });
  let sent = 0;
  let failed = 0;
  let processed = 0;
  const now = Date.now();

  for (const log of candidates) {
    // Exponential backoff for retries.
    if (log.attempts > 0) {
      const backoffMs = Math.min(30 * 60 * 1000, 60 * 1000 * 2 ** (log.attempts - 1));
      if (now - log.updatedAt.getTime() < backoffMs) continue;
    }
    processed++;
    try {
      const attachments = Array.isArray(log.attachments)
        ? (log.attachments as unknown as { filename: string; contentBase64: string }[])
        : undefined;
      await sendMail({
        to: log.toEmail,
        subject: log.subject,
        html: log.html ?? '',
        attachments,
      });
      await prisma.emailLog.update({
        where: { id: log.id },
        data: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 }, lastError: null },
      });
      sent++;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown send error';
      await prisma.emailLog.update({
        where: { id: log.id },
        data: { status: 'FAILED', attempts: { increment: 1 }, lastError: message },
      });
      failed++;
      logger.warn({ err, emailLogId: log.id }, 'Email send failed');
    }
  }
  return { processed, sent, failed };
}
