import type { NextFunction, Request, Response } from 'express';
import { hasPermission, type Permission, type Role } from '@benixms/shared';
import { prisma } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { asyncHandler } from '../lib/http.js';
import { verifyAccessToken } from '../lib/jwt.js';

export const requireAuth = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Missing access token');
  }
  try {
    const payload = verifyAccessToken(header.slice(7));
    req.user = {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      isPlatformAdmin: payload.isPlatformAdmin,
      language: payload.language,
    };
  } catch {
    throw new ApiError(401, 'INVALID_TOKEN', 'Invalid or expired access token');
  }
  next();
});

/**
 * Ensures the authenticated user is an active member of the business in
 * `req.params.businessId` and attaches the membership + business. This is the
 * core tenant-isolation boundary: every business-scoped route uses it.
 */
export const requireBusiness = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
  const businessId = req.params.businessId;
  if (!businessId) throw new ApiError(400, 'MISSING_BUSINESS', 'businessId is required');
  const membership = await prisma.businessMember.findUnique({
    where: { userId_businessId: { userId: req.user.id, businessId } },
    include: { business: true },
  });
  if (!membership || !membership.active) {
    throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this business');
  }
  if (membership.business.suspended) {
    // Suspended businesses keep access to billing/renewal but nothing else.
    const url = req.originalUrl || req.url;
    if (!url.includes('/subscription')) {
      throw new ApiError(
        403,
        'ACCOUNT_SUSPENDED',
        membership.business.suspendedReason || 'This business account is suspended. Contact support.',
      );
    }
  }
  req.membership = membership;
  req.business = membership.business;
  next();
});

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.membership) {
      return next(new ApiError(403, 'FORBIDDEN', 'Business membership required'));
    }
    const allowed = hasPermission(
      req.membership.role as Role,
      permission,
      req.membership.customPermissions,
    );
    if (!allowed) {
      return next(new ApiError(403, 'FORBIDDEN', `Missing permission: ${permission}`));
    }
    next();
  };
}

export function requirePlatformAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user?.isPlatformAdmin) {
    return next(new ApiError(403, 'FORBIDDEN', 'Administrator access required'));
  }
  next();
}
