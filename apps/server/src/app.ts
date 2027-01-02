import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import { createBusinessSchema } from '@benixms/shared';
import { config } from './config.js';
import { logger } from './logger.js';
import { ApiError, errorHandler, notFoundHandler } from './lib/errors.js';
import { asyncHandler, created, ok } from './lib/http.js';
import { toPlain } from './lib/serialize.js';
import { auditMutations } from './middleware/audit.js';
import { requireAuth, requireBusiness } from './middleware/auth.js';
import { createBusiness, listBusinesses } from './services/business.service.js';
import { completeSubscriptionPayment, listPublicPlans } from './services/subscription.service.js';
import { prisma } from './db.js';
import { verifyWebhookSignature } from './services/benixpay.service.js';
import { verifyWhatsAppSignature } from './services/whatsapp.service.js';
import { verifyPaymentById, verifyWebhookHash } from './services/flutterwave.service.js';
import { getExchangeRates } from './services/exchange.service.js';
import {
  addUserReply,
  createSupportTicket,
  getTicketForUser,
  listTicketsForUser,
} from './services/support.service.js';
import { processEmailQueue } from './email/service.js';
import { runScheduledJobs } from './workers/jobs.js';
import adminRouter from './routes/admin.routes.js';
import authRouter from './routes/auth.routes.js';
import businessRouter from './routes/business.routes.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const allowed = [
          config.appUrl,
          'https://ms.benix.space',
          'https://www.ms.benix.space',
          'http://localhost:5173',
          'http://localhost:8081',
          'http://tauri.localhost',
          'https://tauri.localhost',
          'tauri://localhost',
        ];
        if (!config.isProd || allowed.includes(origin)) return callback(null, true);
        return callback(new ApiError(403, 'CORS_BLOCKED', `Origin not allowed: ${origin}`));
      },
      credentials: true,
    }),
  );
  app.use(pinoHttp({ logger }));
  app.use(
    express.json({
      limit: '15mb',
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    }),
  );
  app.use(cookieParser());

  app.use(
    '/api',
    rateLimit({ windowMs: 15 * 60 * 1000, limit: 1000, standardHeaders: true, legacyHeaders: false }),
  );
  app.use(auditMutations);

  app.get('/api/health', (_req, res) => {
    res.json({ data: { status: 'ok', time: new Date().toISOString() } });
  });

  // Scheduler endpoint for Vercel Cron / external cron (protected by CRON_SECRET).
  app.all(
    '/api/cron',
    asyncHandler(async (req, res) => {
      if (!config.cronSecret) {
        throw new ApiError(503, 'CRON_NOT_CONFIGURED', 'CRON_SECRET is not set on the server');
      }
      if (req.headers.authorization !== `Bearer ${config.cronSecret}`) {
        throw new ApiError(401, 'UNAUTHORIZED', 'Invalid cron secret');
      }
      const email = await processEmailQueue(50);
      await runScheduledJobs(new Date());
      return ok(res, { email, ranAt: new Date().toISOString() });
    }),
  );

  app.get(
    '/api/plans',
    asyncHandler(async (_req, res) => ok(res, toPlain(await listPublicPlans()))),
  );

  app.get(
    '/api/exchange-rates',
    asyncHandler(async (req, res) => {
      const base = typeof req.query.base === 'string' && req.query.base ? req.query.base : undefined;
      return ok(res, await getExchangeRates(base));
    }),
  );

  // Public contact/support ticket endpoints (contact page).
  app.post(
    '/api/contact/tickets',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, any>;
      const name = String(body.name ?? '').trim();
      const email = String(body.email ?? '').trim().toLowerCase();
      const subject = String(body.subject ?? '').trim();
      const message = String(body.message ?? '').trim();
      if (!name || !email || !subject || !message) {
        throw new ApiError(400, 'INVALID_TICKET', 'Name, email, subject and message are required');
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new ApiError(400, 'INVALID_EMAIL', 'Please provide a valid email address');
      }
      const ticket = await createSupportTicket({
        name,
        email,
        phone: body.phone ? String(body.phone) : undefined,
        subject,
        message,
      });
      return created(res, ticket);
    }),
  );

  app.get(
    '/api/contact/tickets/:ticketId',
    asyncHandler(async (req, res) => {
      const email = typeof req.query.email === 'string' ? req.query.email : '';
      const ticket = await getTicketForUser(req.params.ticketId, { email });
      return ok(res, ticket);
    }),
  );

  app.post(
    '/api/contact/tickets/:ticketId/reply',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, any>;
      const email = String(body.email ?? '').trim().toLowerCase();
      const reply = String(body.message ?? '').trim();
      if (!email || !reply) throw new ApiError(400, 'INVALID_REPLY', 'Email and message are required');
      const ticket = await addUserReply(req.params.ticketId, {
        body: reply,
        name: String(body.name ?? email),
        email,
      });
      return ok(res, ticket);
    }),
  );

  app.use('/api/auth', authRouter);

  // BenixPay webhook (X-BenixPay-Signature: t=...,v1=... HMAC-SHA256 verified when BENIXPAY_WEBHOOK_SECRET is set).
  app.post(
    '/api/webhooks/benixpay',
    asyncHandler(async (req, res) => {
      const raw = (req as unknown as { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
      const signature = (req.headers['x-benixpay-signature'] ?? req.headers['x-signature']) as
        | string
        | undefined;
      if (config.benixpay.webhookSecret && !verifyWebhookSignature(raw, signature)) {
        throw new ApiError(401, 'INVALID_SIGNATURE', 'Invalid webhook signature');
      }
      const body = (req.body ?? {}) as Record<string, any>;
      const eventName = String(body.event ?? '').toLowerCase();
      const data = (body.data ?? body) as Record<string, any>;
      const reference =
        data.order_reference ?? data.reference ?? body.order_reference ?? body.reference ?? body.payment_reference;
      const status = String(data.status ?? body.status ?? '').toUpperCase();
      const paid =
        eventName === 'payment.successful' || ['PAID', 'SUCCESS', 'SUCCESSFUL', 'COMPLETED'].includes(status);
      if (reference && paid) {
        await completeSubscriptionPayment(String(reference), body);
      }
      return ok(res, { received: true });
    }),
  );

  // Flutterwave webhook: verifies the configured secret hash, then confirms the transaction live.
  app.post(
    '/api/webhooks/flutterwave',
    asyncHandler(async (req, res) => {
      const signature = (req.headers['verif-hash'] ?? req.headers['Verif-Hash']) as string | undefined;
      if (!verifyWebhookHash(signature)) {
        throw new ApiError(401, 'INVALID_SIGNATURE', 'Invalid Flutterwave webhook hash');
      }
      const body = (req.body ?? {}) as Record<string, any>;
      const event = String(body.event ?? body['event.type'] ?? '').toLowerCase();
      const data = (body.data ?? body) as Record<string, any>;
      const reference = data.tx_ref ?? data.txRef ?? data.reference;
      const isCharge = event === 'charge.completed' || event === '' || event.includes('charge');
      if (isCharge && reference) {
        let paid = String(data.status ?? '').toLowerCase() === 'successful';
        let raw: unknown = body;
        if (data.id) {
          try {
            const verified = await verifyPaymentById(data.id);
            paid = verified.paid;
            raw = verified.raw;
          } catch {
            // Fall back to webhook status only if the live verification endpoint is unreachable.
          }
        }
        if (paid) await completeSubscriptionPayment(String(reference), raw);
      }
      return res.status(200).json({ received: true });
    }),
  );

  // WhatsApp Cloud API webhook: verification handshake + delivery status updates.
  app.get('/api/webhooks/whatsapp', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (
      mode === 'subscribe' &&
      config.whatsapp.verifyToken &&
      token === config.whatsapp.verifyToken
    ) {
      res.status(200).send(String(challenge ?? ''));
      return;
    }
    res.status(403).send('forbidden');
  });

  app.post(
    '/api/webhooks/whatsapp',
    asyncHandler(async (req, res) => {
      const raw = (req as unknown as { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
      const signature = req.headers['x-hub-signature-256'] as string | undefined;
      if (!verifyWhatsAppSignature(raw, signature)) {
        throw new ApiError(401, 'INVALID_SIGNATURE', 'Invalid WhatsApp webhook signature');
      }
      const body = (req.body ?? {}) as Record<string, any>;
      const entries = Array.isArray(body.entry) ? body.entry : [];
      for (const entry of entries) {
        for (const change of entry?.changes ?? []) {
          const statuses = change?.value?.statuses;
          if (!Array.isArray(statuses)) continue;
          for (const st of statuses) {
            if (!st?.id) continue;
            const status = String(st.status ?? '').toUpperCase();
            const mapped = status === 'FAILED' ? 'FAILED' : status === 'DELIVERED' ? 'DELIVERED' : status === 'READ' ? 'READ' : null;
            if (!mapped) continue;
            const error = st.errors?.[0]?.title ?? st.errors?.[0]?.message ?? null;
            await prisma.whatsAppLog
              .updateMany({ where: { providerId: String(st.id) }, data: { status: mapped, error: error ?? undefined } })
              .catch(() => undefined);
          }
        }
      }
      return res.status(200).json({ received: true });
    }),
  );

  // Business list/create (user-level)
  app.get(
    '/api/businesses',
    requireAuth,
    asyncHandler(async (req, res) => ok(res, toPlain(await listBusinesses(req.user!.id)))),
  );

  app.post(
    '/api/businesses',
    requireAuth,
    asyncHandler(async (req, res) => {
      const input = createBusinessSchema.parse(req.body);
      const business = await createBusiness(req.user!.id, input);
      return created(res, toPlain(business));
    }),
  );

  // Business-scoped routes (tenant isolation enforced by requireBusiness)
  app.use('/api/businesses/:businessId', requireAuth, requireBusiness, businessRouter);

  app.use('/api/admin', adminRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
