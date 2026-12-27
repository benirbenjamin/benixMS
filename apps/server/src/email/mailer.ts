import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config.js';
import { logger } from '../logger.js';

let transporter: Transporter | null = null;

export function isSmtpConfigured(): boolean {
  return Boolean(config.smtp.password && config.smtp.host && config.smtp.fromEmail);
}

function getTransporter(): Transporter {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: { user: config.smtp.username, pass: config.smtp.password },
      // Resend on port 587 uses STARTTLS; `secure: false` with this option forces TLS upgrade.
      requireTLS: !config.smtp.secure,
    });
  }
  return transporter;
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: { filename: string; contentBase64: string }[];
}

export async function sendMail(email: OutgoingEmail): Promise<void> {
  if (!isSmtpConfigured()) {
    throw new Error('SMTP is not configured (SMTP_PASSWORD missing)');
  }
  await getTransporter().sendMail({
    from: `"${config.smtp.fromName}" <${config.smtp.fromEmail}>`,
    to: email.to,
    subject: email.subject,
    html: email.html,
    text: email.text,
    attachments: email.attachments?.map((a) => ({
      filename: a.filename,
      content: Buffer.from(a.contentBase64, 'base64'),
    })),
  });
}

export async function verifySmtpConnection(): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!isSmtpConfigured()) return { ok: false, error: 'SMTP_PASSWORD is not set' };
    await getTransporter().verify();
    return { ok: true };
  } catch (err) {
    logger.warn({ err }, 'SMTP verification failed');
    return { ok: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}
