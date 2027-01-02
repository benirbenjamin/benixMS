import type { NextFunction, Request, Response } from 'express';
import { writeAudit } from '../lib/audit.js';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Records a lightweight audit entry for every successful mutating API request.
 * Auth actions are audited explicitly in the auth routes. Business-scoped
 * requests include the business id from the tenant middleware.
 */
export function auditMutations(req: Request, res: Response, next: NextFunction) {
  if (!MUTATING.has(req.method)) return next();
  const path = (req.originalUrl || req.url).split('?')[0] ?? '';
  if (
    !path.startsWith('/api') ||
    path.startsWith('/api/auth/') ||
    path === '/api/webhooks/flutterwave'
  ) {
    return next();
  }
  res.on('finish', () => {
    if (res.statusCode >= 400) return;
    const businessId = req.business?.id ?? req.membership?.businessId ?? undefined;
    void writeAudit({
      businessId,
      userId: req.user?.id ?? null,
      action: `${req.method} ${path}`,
      metadata: { status: res.statusCode },
    });
  });
  next();
}
