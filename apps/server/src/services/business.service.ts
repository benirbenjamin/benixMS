import { randomBytes } from 'node:crypto';
import type { CreateBusinessInput } from '@benixms/shared';
import { config } from '../config.js';
import { prisma, type DbClient } from '../db.js';
import { queueEmail } from '../email/service.js';
import { ApiError } from '../lib/errors.js';
import { hashPassword } from '../lib/password.js';
import { createInviteToken } from './auth.service.js';
import { createTrialSubscription, getSubscriptionState } from './subscription.service.js';

export async function createBusiness(userId: string, input: CreateBusinessInput) {
  const business = await prisma.$transaction(async (tx) => {
    const biz = await tx.business.create({
      data: {
        name: input.name,
        businessType: input.businessType,
        currency: input.currency,
        language: input.language,
        phone: input.phone,
        email: input.email || null,
        address: input.address,
        logoUrl: input.logoUrl,
      },
    });
    await tx.businessMember.create({
      data: { userId, businessId: biz.id, role: 'OWNER' },
    });
    await tx.branch.create({
      data: { businessId: biz.id, name: input.defaultBranchName || 'Main', isDefault: true },
    });
    await createTrialSubscription(biz.id, tx);
    return biz;
  });
  return business;
}

export async function listBusinesses(userId: string) {
  const memberships = await prisma.businessMember.findMany({
    where: { userId, active: true },
    include: { business: true },
    orderBy: { createdAt: 'asc' },
  });
  return memberships.map((m) => ({
    ...m.business,
    role: m.role,
    customPermissions: m.customPermissions,
    branchId: m.branchId,
  }));
}

export async function updateBusiness(businessId: string, input: Record<string, unknown>) {
  return prisma.business.update({
    where: { id: businessId },
    data: {
      name: input.name as string | undefined,
      phone: input.phone as string | null | undefined,
      email: input.email as string | null | undefined,
      address: input.address as string | null | undefined,
      logoUrl: input.logoUrl as string | null | undefined,
      currency: input.currency as string | undefined,
      language: input.language as string | undefined,
      allowNegativeStock: input.allowNegativeStock as boolean | undefined,
      costingMethod: input.costingMethod as string | undefined,
      taxRate: input.taxRate as number | undefined,
    },
  });
}

export async function listBranches(businessId: string) {
  return prisma.branch.findMany({ where: { businessId }, orderBy: { createdAt: 'asc' } });
}

export async function createBranch(businessId: string, input: { name: string; address?: string; phone?: string }) {
  const state = await getSubscriptionState(businessId);
  const maxBranches = state.limits?.maxBranches ?? null;
  if (maxBranches !== null) {
    const count = await prisma.branch.count({ where: { businessId } });
    if (count >= maxBranches) {
      throw new ApiError(402, 'PLAN_LIMIT', `Branch limit reached (${count}/${maxBranches}). Upgrade your plan.`);
    }
  }
  return prisma.branch.create({
    data: { businessId, name: input.name, address: input.address, phone: input.phone },
  });
}

export async function listMembers(businessId: string, client: DbClient = prisma) {
  const members = await client.businessMember.findMany({
    where: { businessId },
    include: { user: { select: { id: true, email: true, name: true, emailVerified: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return members.map((m) => ({
    id: m.id,
    userId: m.userId,
    email: m.user.email,
    name: m.user.name,
    role: m.role,
    customPermissions: m.customPermissions,
    branchId: m.branchId,
    active: m.active,
  }));
}

export async function inviteMember(
  businessId: string,
  input: { email: string; name: string; role: string; branchId?: string; customPermissions?: string[] },
  businessName: string,
  language: string,
) {
  const email = input.email.trim().toLowerCase();
  // Enforce plan employee limit.
  const state = await getSubscriptionState(businessId);
  const maxEmployees = state.limits?.maxEmployees ?? null;
  if (maxEmployees !== null) {
    const count = await prisma.businessMember.count({ where: { businessId, active: true } });
    if (count >= maxEmployees) {
      throw new ApiError(402, 'PLAN_LIMIT', `Employee limit reached (${count}/${maxEmployees}). Upgrade your plan.`);
    }
  }

  let user = await prisma.user.findUnique({ where: { email } });
  let isNewUser = false;
  if (user) {
    const existing = await prisma.businessMember.findUnique({
      where: { userId_businessId: { userId: user.id, businessId } },
    });
    if (existing) throw new ApiError(409, 'ALREADY_MEMBER', 'This user is already a member of the business');
  } else {
    // Create an account the invited employee activates via the invite link.
    const randomPassword = randomBytes(24).toString('hex');
    user = await prisma.user.create({
      data: { email, name: input.name, passwordHash: await hashPassword(randomPassword), language },
    });
    isNewUser = true;
  }

  const member = await prisma.businessMember.create({
    data: {
      userId: user.id,
      businessId,
      role: input.role,
      branchId: input.branchId,
      customPermissions: input.customPermissions ?? [],
    },
  });

  if (isNewUser) {
    const token = await createInviteToken(user.id);
    const link = `${config.appUrl}/reset-password?token=${token}`;
    await queueEmail({
      businessId,
      to: email,
      template: 'reset_password',
      language,
      vars: { name: input.name, link },
      businessName,
    });
  }

  return {
    id: member.id,
    userId: user.id,
    email: user.email,
    name: user.name,
    role: member.role,
    customPermissions: member.customPermissions,
    active: member.active,
  };
}

export async function updateMember(
  businessId: string,
  memberId: string,
  input: { role?: string; branchId?: string | null; customPermissions?: string[] | null; active?: boolean },
) {
  const member = await prisma.businessMember.findFirst({ where: { id: memberId, businessId } });
  if (!member) throw new ApiError(404, 'MEMBER_NOT_FOUND', 'Employee not found');
  if (member.role === 'OWNER') throw new ApiError(403, 'CANNOT_MODIFY_OWNER', 'The business owner cannot be modified');
  if (input.role === 'OWNER') throw new ApiError(400, 'INVALID_ROLE', 'Cannot assign the OWNER role');

  return prisma.businessMember.update({
    where: { id: memberId },
    data: {
      role: input.role,
      branchId: input.branchId === null ? null : input.branchId,
      customPermissions: input.customPermissions === null ? [] : input.customPermissions,
      active: input.active,
    },
  });
}

export async function listDevices(businessId: string) {
  return prisma.device.findMany({ where: { businessId }, orderBy: { lastSeenAt: 'desc' } });
}
