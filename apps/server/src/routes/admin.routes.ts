import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { verifySmtpConnection } from '../email/mailer.js';
import { asyncHandler, created, ok } from '../lib/http.js';
import { toPlain } from '../lib/serialize.js';
import { requireAuth, requirePlatformAdmin } from '../middleware/auth.js';
import * as adminService from '../services/admin.service.js';
import { sendWhatsAppMessage } from '../services/whatsapp.service.js';
import {
  adminReplyToTicket,
  listAllTickets,
  updateTicketStatus,
} from '../services/support.service.js';

const router = Router();
router.use(requireAuth, requirePlatformAdmin);

router.get(
  '/overview',
  asyncHandler(async (_req, res) => ok(res, await adminService.getAdminOverview())),
);

router.get(
  '/businesses',
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    return ok(res, await adminService.listAdminBusinesses({ search }));
  }),
);

router.get(
  '/payments',
  asyncHandler(async (_req, res) => ok(res, await adminService.listAdminPayments())),
);

router.get(
  '/emails',
  asyncHandler(async (_req, res) => ok(res, await adminService.listAdminEmails())),
);

router.get(
  '/ai-usage',
  asyncHandler(async (_req, res) => ok(res, await adminService.getAdminAiUsage())),
);

router.get(
  '/audit-logs',
  asyncHandler(async (_req, res) => ok(res, await adminService.listAuditLogs())),
);

router.post(
  '/smtp/test',
  asyncHandler(async (_req, res) => ok(res, await verifySmtpConnection())),
);

const planSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  monthlyPrice: z.number().nonnegative(),
  quarterlyPrice: z.number().nonnegative().nullable().optional(),
  semiAnnualPrice: z.number().nonnegative().nullable().optional(),
  yearlyPrice: z.number().nonnegative().nullable().optional(),
  graceDays: z.number().int().min(0).default(14),
  limits: z.record(z.any()),
  features: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

router.post(
  '/plans',
  asyncHandler(async (req, res) => {
    const input = planSchema.parse(req.body);
    const plan = await prisma.subscriptionPlan.create({
      data: {
        code: input.code,
        name: input.name,
        description: input.description,
        monthlyPrice: input.monthlyPrice,
        quarterlyPrice: input.quarterlyPrice ?? undefined,
        semiAnnualPrice: input.semiAnnualPrice ?? undefined,
        yearlyPrice: input.yearlyPrice ?? undefined,
        graceDays: input.graceDays,
        limits: input.limits as never,
        features: input.features ?? [],
        isActive: input.isActive ?? true,
        sortOrder: input.sortOrder ?? 0,
      },
    });
    return created(res, toPlain(plan));
  }),
);

router.patch(
  '/plans/:planId',
  asyncHandler(async (req, res) => {
    const input = planSchema.partial().parse(req.body);
    const plan = await prisma.subscriptionPlan.update({
      where: { id: req.params.planId },
      data: {
        code: input.code,
        name: input.name,
        description: input.description,
        monthlyPrice: input.monthlyPrice,
        quarterlyPrice: input.quarterlyPrice,
        semiAnnualPrice: input.semiAnnualPrice,
        yearlyPrice: input.yearlyPrice,
        graceDays: input.graceDays,
        limits: input.limits as never,
        features: input.features,
        isActive: input.isActive,
        sortOrder: input.sortOrder,
      },
    });
    return ok(res, toPlain(plan));
  }),
);

router.patch(
  '/businesses/:businessId/suspend',
  asyncHandler(async (req, res) => {
    const input = z.object({ suspended: z.boolean(), reason: z.string().optional() }).parse(req.body);
    const business = await prisma.business.update({
      where: { id: req.params.businessId },
      data: {
        suspended: input.suspended,
        suspendedAt: input.suspended ? new Date() : null,
        suspendedReason: input.suspended ? input.reason ?? 'Suspended by administrator' : null,
      },
      select: { id: true, name: true, suspended: true, suspendedAt: true, suspendedReason: true },
    });
    return ok(res, toPlain(business));
  }),
);

router.post(
  '/emails/:emailLogId/retry',
  asyncHandler(async (req, res) => {
    const log = await prisma.emailLog.update({
      where: { id: req.params.emailLogId },
      data: { status: 'PENDING', attempts: 0, lastError: null },
    });
    return ok(res, toPlain({ id: log.id, status: log.status }));
  }),
);

// ── AI provider balance (admin only) ─────────────────────────────────────
router.get(
  '/ai/balance',
  asyncHandler(async (_req, res) => ok(res, await adminService.getAdminAiBalance())),
);

// ── Support tickets ──────────────────────────────────────────────────────
router.get(
  '/support/tickets',
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    return ok(res, await listAllTickets({ status }));
  }),
);

router.post(
  '/support/tickets/:ticketId/reply',
  asyncHandler(async (req, res) => {
    const input = z
      .object({
        message: z.string().min(1),
        sendEmail: z.boolean().optional(),
        sendWhatsApp: z.boolean().optional(),
      })
      .parse(req.body);
    const ticket = await adminReplyToTicket(req.params.ticketId, {
      body: input.message,
      senderUserId: req.user!.id,
      senderName: req.user!.name || 'BenixMS Support',
      sendEmail: input.sendEmail,
      sendWhatsApp: input.sendWhatsApp,
    });
    return ok(res, ticket);
  }),
);

router.patch(
  '/support/tickets/:ticketId/status',
  asyncHandler(async (req, res) => {
    const input = z.object({ status: z.enum(['OPEN', 'ANSWERED', 'CLOSED']) }).parse(req.body);
    return ok(res, await updateTicketStatus(req.params.ticketId, input.status));
  }),
);

// ── Plans ────────────────────────────────────────────────────────────────
router.get(
  '/plans',
  asyncHandler(async (_req, res) => ok(res, await adminService.listAdminPlans())),
);

// ── Users ────────────────────────────────────────────────────────────────
router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    return ok(res, await adminService.listAdminUsers({ search }));
  }),
);

const adminUserSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.string().email().optional(),
  isPlatformAdmin: z.boolean().optional(),
  suspended: z.boolean().optional(),
  reason: z.string().optional(),
  password: z.string().min(8).optional(),
});

router.patch(
  '/users/:userId',
  asyncHandler(async (req, res) => {
    const input = adminUserSchema.parse(req.body);
    const user = await adminService.updateAdminUser(req.params.userId, input, req.user!.id);
    return ok(res, user);
  }),
);

// ── Business subscription & negotiated pricing ───────────────────────────
const subscriptionUpdateSchema = z.object({
  planId: z.string().optional(),
  months: z.number().int().min(1).max(120).optional(),
  currentPeriodEnd: z.string().optional(),
  status: z.string().optional(),
  customMonthlyPrice: z.number().nonnegative().nullable().optional(),
  customPriceNote: z.string().nullable().optional(),
});

router.patch(
  '/businesses/:businessId/subscription',
  asyncHandler(async (req, res) => {
    const input = subscriptionUpdateSchema.parse(req.body);
    const updated = await adminService.updateBusinessSubscription(req.params.businessId, input, req.user!.id);
    return ok(res, updated);
  }),
);

// ── Manual payments ──────────────────────────────────────────────────────
const manualPaymentSchema = z.object({
  planId: z.string().optional(),
  months: z.number().int().min(1).max(36).optional(),
  amount: z.number().nonnegative().optional(),
  method: z.string().optional(),
  reference: z.string().optional(),
  note: z.string().optional(),
  currency: z.string().optional(),
});

router.post(
  '/businesses/:businessId/payments/manual',
  asyncHandler(async (req, res) => {
    const input = manualPaymentSchema.parse(req.body);
    const payment = await adminService.createManualPayment(req.params.businessId, input, req.user!.id);
    return created(res, payment);
  }),
);

const confirmPaymentSchema = z.object({
  message: z.string().optional(),
  sendEmail: z.boolean().optional(),
  sendWhatsApp: z.boolean().optional(),
});

router.post(
  '/payments/:paymentId/confirm',
  asyncHandler(async (req, res) => {
    const input = confirmPaymentSchema.parse(req.body ?? {});
    const result = await adminService.confirmManualPayment(req.params.paymentId, input, req.user!.id);
    return ok(res, result);
  }),
);

router.post(
  '/payments/:paymentId/cancel',
  asyncHandler(async (req, res) => {
    return ok(res, await adminService.cancelManualPayment(req.params.paymentId, req.user!.id));
  }),
);

router.post(
  '/payments/:paymentId/message',
  asyncHandler(async (req, res) => {
    const input = confirmPaymentSchema.parse(req.body ?? {});
    return ok(res, await adminService.sendPaymentMessage(req.params.paymentId, input));
  }),
);

// ── WhatsApp logs & test ─────────────────────────────────────────────────
router.get(
  '/whatsapp/logs',
  asyncHandler(async (_req, res) => ok(res, await adminService.listAdminWhatsAppLogs())),
);

router.post(
  '/whatsapp/test',
  asyncHandler(async (req, res) => {
    const input = z.object({ phone: z.string().min(5), message: z.string().min(1) }).parse(req.body);
    return ok(res, await sendWhatsAppMessage({ to: input.phone, message: input.message, useText: true }));
  }),
);

export default router;
