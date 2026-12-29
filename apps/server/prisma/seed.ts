import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const UNLIMITED = {
  maxProducts: null,
  maxEmployees: null,
  maxBranches: null,
  maxDevices: null,
  aiRequestsPerMonth: null,
  reportsAccess: true,
  advancedAnalytics: true,
  storageMb: null,
};

async function main() {
  const plans = [
    {
      code: 'starter',
      name: 'Starter',
      description: 'For small shops getting started.',
      monthlyPrice: 10000,
      quarterlyPrice: 27000,
      semiAnnualPrice: 50000,
      yearlyPrice: 96000,
      graceDays: 14,
      sortOrder: 1,
      features: ['inventory', 'sales', 'purchases', 'ai_assistant'],
      limits: {
        maxProducts: 500,
        maxEmployees: 3,
        maxBranches: 1,
        maxDevices: 2,
        aiRequestsPerMonth: 200,
        reportsAccess: true,
        advancedAnalytics: false,
        storageMb: 500,
      },
    },
    {
      code: 'pro',
      name: 'Pro',
      description: 'For growing businesses with several employees.',
      monthlyPrice: 25000,
      quarterlyPrice: 68000,
      semiAnnualPrice: 125000,
      yearlyPrice: 240000,
      graceDays: 14,
      sortOrder: 2,
      features: ['inventory', 'sales', 'purchases', 'ai_assistant', 'advanced_analytics', 'multi_branch'],
      limits: {
        maxProducts: 5000,
        maxEmployees: 15,
        maxBranches: 5,
        maxDevices: 10,
        aiRequestsPerMonth: 2000,
        reportsAccess: true,
        advancedAnalytics: true,
        storageMb: 5000,
      },
    },
    {
      code: 'business',
      name: 'Business',
      description: 'Unlimited operations for large businesses.',
      monthlyPrice: 60000,
      quarterlyPrice: 165000,
      semiAnnualPrice: 300000,
      yearlyPrice: 576000,
      graceDays: 14,
      sortOrder: 3,
      features: ['inventory', 'sales', 'purchases', 'ai_assistant', 'advanced_analytics', 'multi_branch', 'priority_support'],
      limits: UNLIMITED,
    },
  ];

  for (const plan of plans) {
    await prisma.subscriptionPlan.upsert({
      where: { code: plan.code },
      create: {
        code: plan.code,
        name: plan.name,
        description: plan.description,
        monthlyPrice: plan.monthlyPrice,
        quarterlyPrice: plan.quarterlyPrice,
        semiAnnualPrice: plan.semiAnnualPrice,
        yearlyPrice: plan.yearlyPrice,
        graceDays: plan.graceDays,
        sortOrder: plan.sortOrder,
        features: plan.features,
        limits: plan.limits,
      },
      update: {},
    });
  }
  console.log(`Seeded ${plans.length} subscription plans.`);

  const adminEmail = (process.env.ADMIN_EMAIL?.trim() || 'admin@benixms.local').toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD?.trim();
  const adminEmails = [
    ...new Set(
      ['benirabok@gmail.com', adminEmail, ...(process.env.ADMIN_EMAILS ?? '').split(',')]
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!existingAdmin) {
    if (adminPassword) {
      const passwordHash = await bcrypt.hash(adminPassword, 12);
      await prisma.user.create({
        data: {
          email: adminEmail,
          name: 'Platform Administrator',
          passwordHash,
          isPlatformAdmin: true,
          emailVerified: true,
          language: 'en',
        },
      });
      console.log(`Created platform admin: ${adminEmail}`);
    } else {
      console.log(`Skipped creating platform admin ${adminEmail}: set ADMIN_PASSWORD to create it.`);
    }
  } else {
    console.log(`Platform admin already exists: ${adminEmail}`);
  }

  const promoted = await prisma.user.updateMany({
    where: { email: { in: adminEmails }, isPlatformAdmin: false },
    data: { isPlatformAdmin: true },
  });
  if (promoted.count > 0) {
    console.log(`Promoted ${promoted.count} account(s) to platform admin.`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
