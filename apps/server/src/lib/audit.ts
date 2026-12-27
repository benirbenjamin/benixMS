import type { Request } from 'express';
import { prisma, type DbClient } from '../db.js';
import { logger } from '../logger.js';

export interface AuditEntry {
  businessId?: string | null;
  userId?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
  req?: Request;
}

export async function writeAudit(entry: AuditEntry, client: DbClient = prisma): Promise<void> {
  try {
    await client.auditLog.create({
      data: {
        businessId: entry.businessId ?? undefined,
        userId: entry.userId ?? entry.req?.user?.id ?? undefined,
        action: entry.action,
        entityType: entry.entityType ?? undefined,
        entityId: entry.entityId ?? undefined,
        ip: entry.req?.ip,
        userAgent: entry.req?.headers['user-agent'],
        metadata: (entry.metadata ?? undefined) as never,
      },
    });
  } catch (err) {
    logger.warn({ err, action: entry.action }, 'Failed to write audit log');
  }
}
