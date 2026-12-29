import dotenv from 'dotenv';
import { resolve } from 'node:path';

// Load apps/server/.env first, then fall back to the monorepo root .env.
dotenv.config({ path: resolve(process.cwd(), '.env') });
dotenv.config({ path: resolve(process.cwd(), '../../.env') });

const env = process.env;

function bool(value: string | undefined, fallback = false): boolean {
  if (value === undefined) return fallback;
  return value === 'true' || value === '1';
}

function emailList(...values: (string | undefined)[]): string[] {
  return Array.from(
    new Set(
      values
        .flatMap((value) => (value ?? '').split(','))
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
}

export const config = {
  env: env.NODE_ENV ?? 'development',
  isProd: env.NODE_ENV === 'production',
  port: Number(env.PORT ?? 4000),
  appUrl: env.APP_URL ?? 'http://localhost:5173',
  databaseUrl: env.DATABASE_URL ?? '',
  jwt: {
    accessSecret: env.JWT_ACCESS_SECRET ?? 'dev-access-secret-change-me',
    refreshSecret: env.JWT_REFRESH_SECRET ?? 'dev-refresh-secret-change-me',
    accessTtl: env.ACCESS_TOKEN_TTL ?? '15m',
    refreshDays: Number(env.REFRESH_TOKEN_TTL_DAYS ?? 30),
  },
  entitlementSecret: env.ENTITLEMENT_SIGNING_SECRET ?? 'dev-entitlement-secret-change-me',
  cronSecret: env.CRON_SECRET ?? '',
  adminEmails: emailList('benirabok@gmail.com', env.ADMIN_EMAIL, env.ADMIN_EMAILS),
  deepseek: {
    apiKey: env.DEEPSEEK_API_KEY ?? '',
    baseUrl: env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com',
    model: env.DEEPSEEK_MODEL ?? 'deepseek-flash',
  },
  vision: {
    apiKey: env.VISION_API_KEY ?? '',
    baseUrl: env.VISION_BASE_URL ?? '',
    model: env.VISION_MODEL ?? '',
  },
  smtp: {
    host: env.SMTP_HOST ?? 'smtp.resend.com',
    port: Number(env.SMTP_PORT ?? 587),
    secure: bool(env.SMTP_SECURE, false),
    username: env.SMTP_USERNAME ?? 'resend',
    password: env.SMTP_PASSWORD ?? '',
    fromEmail: env.SMTP_FROM_EMAIL ?? 'notifications@yourdomain.com',
    fromName: env.SMTP_FROM_NAME ?? 'BenixMS',
  },
  benixpay: {
    baseUrl: env.BENIXPAY_BASE_URL ?? '',
    apiKey: env.BENIXPAY_API_KEY ?? '',
    apiSecret: env.BENIXPAY_API_SECRET ?? '',
    initiatePath: env.BENIXPAY_INITIATE_PATH ?? '',
    verifyPath: env.BENIXPAY_VERIFY_PATH ?? '',
    webhookSecret: env.BENIXPAY_WEBHOOK_SECRET ?? '',
    currency: env.BENIXPAY_CURRENCY ?? 'RWF',
  },
  policy: {
    graceDays: Number(env.SUBSCRIPTION_GRACE_DAYS ?? 14),
    syncMaxIntervalDays: Number(env.SYNC_MAX_INTERVAL_DAYS ?? 2),
  },
} as const;

export type AppConfig = typeof config;
