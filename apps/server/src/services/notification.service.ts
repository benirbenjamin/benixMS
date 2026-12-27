import { prisma, type DbClient } from '../db.js';
import { startOfDayUTC } from '../lib/periods.js';

export interface NotificationInput {
  businessId: string;
  userId?: string | null;
  type: string;
  title: string;
  message: string;
  data?: Record<string, unknown>;
}

export function createNotification(input: NotificationInput, client: DbClient = prisma) {
  return client.notification.create({
    data: {
      businessId: input.businessId,
      userId: input.userId ?? undefined,
      type: input.type,
      title: input.title,
      message: input.message,
      data: (input.data ?? undefined) as never,
    },
  });
}

/** Create at most one notification of `type` per business per UTC day. */
export async function notifyOncePerDay(input: NotificationInput, client: DbClient = prisma) {
  const existing = await client.notification.findFirst({
    where: { businessId: input.businessId, type: input.type, createdAt: { gte: startOfDayUTC(new Date()) } },
  });
  if (existing) return existing;
  return createNotification(input, client);
}

/** Emit a low-stock notification for a product at most once per day. */
export async function notifyLowStockOnce(
  client: DbClient,
  businessId: string,
  product: { id: string; name: string; quantityOnHand: number; unit: string; minStockLevel: number },
): Promise<void> {
  const todays = await client.notification.findMany({
    where: { businessId, type: 'LOW_STOCK', createdAt: { gte: startOfDayUTC(new Date()) } },
    select: { data: true },
  });
  const already = todays.some((n) => (n.data as { productId?: string } | null)?.productId === product.id);
  if (already) return;
  await client.notification.create({
    data: {
      businessId,
      type: 'LOW_STOCK',
      title: 'Low stock',
      message: `${product.name} is low: ${product.quantityOnHand} ${product.unit} left (minimum ${product.minStockLevel})`,
      data: { productId: product.id } as never,
    },
  });
}
