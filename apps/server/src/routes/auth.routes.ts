import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
} from '@benixms/shared';
import { z } from 'zod';
import { asyncHandler, created, ok } from '../lib/http.js';
import { ApiError } from '../lib/errors.js';
import { writeAudit } from '../lib/audit.js';
import { requireAuth } from '../middleware/auth.js';
import * as auth from '../services/auth.service.js';

const router = Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false });

const deviceIdOf = (req: { headers: Record<string, unknown> }) =>
  typeof req.headers['x-device-id'] === 'string' ? (req.headers['x-device-id'] as string) : undefined;

router.post(
  '/register',
  authLimiter,
  asyncHandler(async (req, res) => {
    const input = registerSchema.parse(req.body);
    const result = await auth.register(input, deviceIdOf(req));
    await writeAudit({ userId: result.user.id, action: 'auth.register' });
    return created(res, result);
  }),
);

router.post(
  '/login',
  authLimiter,
  asyncHandler(async (req, res) => {
    const input = loginSchema.parse(req.body);
    const result = await auth.login(input, deviceIdOf(req));
    await writeAudit({ userId: result.user.id, action: 'auth.login' });
    return ok(res, result);
  }),
);

router.post(
  '/refresh',
  authLimiter,
  asyncHandler(async (req, res) => {
    const input = refreshSchema.parse(req.body);
    const result = await auth.refresh(input.refreshToken, deviceIdOf(req));
    return ok(res, result);
  }),
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined;
    return ok(res, await auth.logout(refreshToken));
  }),
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    return ok(res, await auth.me(req.user!.id));
  }),
);

router.post(
  '/forgot-password',
  authLimiter,
  asyncHandler(async (req, res) => {
    const input = forgotPasswordSchema.parse(req.body);
    return ok(res, await auth.forgotPassword(input.email));
  }),
);

router.post(
  '/reset-password',
  authLimiter,
  asyncHandler(async (req, res) => {
    const input = resetPasswordSchema.parse(req.body);
    return ok(res, await auth.resetPassword(input.token, input.password));
  }),
);

router.post(
  '/verify-email',
  asyncHandler(async (req, res) => {
    const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
    if (!token) throw new ApiError(400, 'INVALID_TOKEN', 'Token is required');
    return ok(res, await auth.verifyEmail(token));
  }),
);

export default router;
