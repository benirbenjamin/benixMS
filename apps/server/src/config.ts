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
  appUrl: env.APP_URL || (env.NODE_ENV === 'production' ? 'https://ms.benix.space' : 'http://localhost:5173'),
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
  flutterwave: {
    publicKey: env.FLUTTERWAVE_PUBLIC_KEY ?? '',
    secretKey: env.FLUTTERWAVE_SECRET_KEY ?? '',
    encryptionKey: env.FLUTTERWAVE_ENCRYPTION_KEY ?? '',
    webhookHash: env.FLUTTERWAVE_WEBHOOK_HASH ?? '',
    baseUrl: env.FLUTTERWAVE_BASE_URL || 'https://api.flutterwave.com/v3',
    redirectUrl: env.FLUTTERWAVE_REDIRECT_URL ?? '',
    paymentOptions: env.FLUTTERWAVE_PAYMENT_OPTIONS || 'card,mobilemoney,banktransfer,ussd',
  },
  billing: {
    /** Platform plan prices are stored in this currency; other currencies use live conversion. */
    baseCurrency: env.PLATFORM_BASE_CURRENCY || env.BENIXPAY_CURRENCY || 'RWF',
  },
  exchangeRate: {
    apiUrl: env.EXCHANGE_RATE_API_URL || 'https://open.er-api.com/v6/latest',
    cacheMinutes: Number(env.EXCHANGE_RATE_CACHE_MINUTES ?? 10),
  },
  benixpay: {
    baseUrl: env.BENIXPAY_BASE_URL || 'https://benix.space',
    apiKey: env.BENIXPAY_API_KEY ?? '',
    apiSecret: env.BENIXPAY_API_SECRET ?? '',
    initiatePath: env.BENIXPAY_INITIATE_PATH || '/api/v1/benixpay/checkout',
    verifyPath: env.BENIXPAY_VERIFY_PATH ?? '',
    webhookSecret: env.BENIXPAY_WEBHOOK_SECRET ?? '',
    currency: env.BENIXPAY_CURRENCY ?? 'RWF',
  },
  whatsapp: {
    accessToken: env.WHATSAPP_ACCESS_TOKEN ?? '',
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID ?? '',
    businessAccountId: env.WHATSAPP_BUSINESS_ACCOUNT_ID ?? '',
    apiVersion: env.WHATSAPP_API_VERSION || 'v20.0',
    verifyToken: env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ?? '',
    appSecret: env.WHATSAPP_APP_SECRET ?? '',
    /// Optional approved Meta template used for business-initiated messages ({{1}} = message body).
    templateName: env.WHATSAPP_TEMPLATE_NAME ?? '',
    templateLanguage: env.WHATSAPP_TEMPLATE_LANGUAGE || 'en_US',
    defaultCountryCode: env.WHATSAPP_DEFAULT_COUNTRY_CODE || '250',
  },
  policy: {
    graceDays: Number(env.SUBSCRIPTION_GRACE_DAYS ?? 14),
    syncMaxIntervalDays: Number(env.SYNC_MAX_INTERVAL_DAYS ?? 2),
  },
} as const;

export type AppConfig = typeof config;
