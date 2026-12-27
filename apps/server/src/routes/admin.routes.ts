import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { verifySmtpConnection } from '../email/mailer.js';
import { asyncHandler, created, ok } from '../lib/http.js';
import { toPlain } from '../lib/serialize.js';
import { requireAuth, requirePlatformAdmin } from '../middleware/auth.js';
import * as adminService from '../services/admin.service.js';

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

export default router;
