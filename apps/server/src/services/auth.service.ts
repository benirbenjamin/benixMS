import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { isSmtpConfigured } from '../email/mailer.js';
import { queueEmail } from '../email/service.js';
import { ApiError } from '../lib/errors.js';
import { signAccessToken } from '../lib/jwt.js';
import { comparePassword, hashPassword } from '../lib/password.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

type TokenUser = { id: string; email: string; name: string; isPlatformAdmin: boolean; language: string };

export function mapUser(user: {
  id: string;
  email: string;
  name: string;
  language: string;
  emailVerified: boolean;
  isPlatformAdmin: boolean;
  suspended?: boolean;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    language: user.language,
    emailVerified: user.emailVerified,
    isPlatformAdmin: user.isPlatformAdmin,
    suspended: Boolean(user.suspended),
  };
}

async function issueTokens(user: TokenUser, deviceId?: string) {
  const accessToken = signAccessToken(user);
  const refreshToken = randomBytes(48).toString('hex');
  const expiresAt = new Date(Date.now() + config.jwt.refreshDays * DAY_MS);
  await prisma.refreshToken.create({
    data: { userId: user.id, tokenHash: sha256(refreshToken), expiresAt, deviceId },
  });
  return { accessToken, refreshToken };
}

async function createAuthToken(userId: string, type: 'EMAIL_VERIFY' | 'PASSWORD_RESET', ttlMs: number) {
  const raw = randomBytes(32).toString('hex');
  await prisma.authToken.create({
    data: { userId, type, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + ttlMs) },
  });
  return raw;
}

export async function register(input: { name: string; email: string; password: string; language: string }, deviceId?: string) {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new ApiError(409, 'EMAIL_IN_USE', 'An account with this email already exists');

  const passwordHash = await hashPassword(input.password);
  const user = await prisma.user.create({
    data: {
      name: input.name,
      email,
      passwordHash,
      language: input.language,
      isPlatformAdmin: config.adminEmails.includes(email),
    },
  });

  const verifyRaw = await createAuthToken(user.id, 'EMAIL_VERIFY', 24 * 60 * 60 * 1000);
  const link = `${config.appUrl}/verify-email?token=${verifyRaw}`;
  await queueEmail({
    to: user.email,
    template: 'verify_email',
    language: user.language,
    vars: { name: user.name, link },
    businessName: 'BenixMS',
  });

  const tokens = await issueTokens(user, deviceId);
  return { user: mapUser(user), tokens };
}

export async function login(input: { email: string; password: string }, deviceId?: string) {
  const email = input.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  const valid = await comparePassword(input.password, user.passwordHash);
  if (!valid) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  if (user.suspended) {
    throw new ApiError(403, 'ACCOUNT_SUSPENDED', user.suspendedReason || 'This account has been suspended. Contact support.');
  }
  const tokens = await issueTokens(user, deviceId);
  return { user: mapUser(user), tokens };
}

export async function refresh(refreshToken: string, deviceId?: string) {
  const tokenHash = sha256(refreshToken);
  const record = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (!record || record.revokedAt || record.expiresAt.getTime() < Date.now()) {
    throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired');
  }
  const user = await prisma.user.findUnique({ where: { id: record.userId } });
  if (!user) throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'User not found');
  if (user.suspended) {
    throw new ApiError(403, 'ACCOUNT_SUSPENDED', user.suspendedReason || 'This account has been suspended. Contact support.');
  }
  // Rotate: revoke the old refresh token and issue a new pair.
  await prisma.refreshToken.update({ where: { id: record.id }, data: { revokedAt: new Date() } });
  const tokens = await issueTokens(user, deviceId ?? record.deviceId ?? undefined);
  return { user: mapUser(user), tokens };
}

export async function logout(refreshToken?: string) {
  if (!refreshToken) return { ok: true };
  await prisma.refreshToken
    .updateMany({ where: { tokenHash: sha256(refreshToken) }, data: { revokedAt: new Date() } })
    .catch(() => undefined);
  return { ok: true };
}

export async function me(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { memberships: { where: { active: true }, include: { business: true } } },
  });
  if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
  return {
    ...mapUser(user),
    memberships: user.memberships.map((m) => ({
      businessId: m.businessId,
      businessName: m.business.name,
      role: m.role,
      customPermissions: m.customPermissions,
      branchId: m.branchId,
    })),
  };
}

export async function forgotPassword(emailInput: string) {
  const email = emailInput.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  let devLink: string | undefined;
  if (user) {
    const token = await createAuthToken(user.id, 'PASSWORD_RESET', 60 * 60 * 1000);
    const link = `${config.appUrl}/reset-password?token=${token}`;
    await queueEmail({
      to: user.email,
      template: 'reset_password',
      language: user.language,
      vars: { name: user.name, link },
      businessName: 'BenixMS',
    });
    if (!config.isProd && !isSmtpConfigured()) devLink = link;
  }
  // Always respond the same way to avoid revealing whether an account exists.
  return { queued: true, devLink };
}

export async function resetPassword(token: string, password: string) {
  const record = await prisma.authToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!record || record.type !== 'PASSWORD_RESET' || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    throw new ApiError(400, 'INVALID_TOKEN', 'Reset link is invalid or has expired');
  }
  const passwordHash = await hashPassword(password);
  await prisma.$transaction([
    prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
    prisma.authToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    prisma.refreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);
  return { ok: true };
}

export async function verifyEmail(token: string) {
  const record = await prisma.authToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!record || record.type !== 'EMAIL_VERIFY' || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    throw new ApiError(400, 'INVALID_TOKEN', 'Verification link is invalid or has expired');
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: record.userId }, data: { emailVerified: true } }),
    prisma.authToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
  ]);
  return { ok: true };
}

/** Create a PASSWORD_RESET token for an invited employee so they can set a password. */
export async function createInviteToken(userId: string): Promise<string> {
  return createAuthToken(userId, 'PASSWORD_RESET', 7 * 24 * 60 * 60 * 1000);
}
