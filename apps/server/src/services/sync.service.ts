import {
  syncIntervalStatus,
  type SyncOperation,
  type SyncPullResponse,
  type SyncPushResponse,
  type SyncPushResult,
} from '@benixms/shared';
import { config } from '../config.js';
import { prisma, type TxClient } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { toPlain } from '../lib/serialize.js';
import { isKnownStockStatus, normalizeCostStatus, normalizeStockStatus } from './costing.js';
import { getSubscriptionState } from './subscription.service.js';
import {
  applyCustomerPayment,
  applyExpense,
  applyPurchase,
  applySale,
  applyStockAdjustment,
  applyStockTransfer,
  applySupplierPayment,
  type PurchaseInput,
  type SaleInput,
} from './inventory.service.js';

class ConflictError extends Error {
  constructor(
    public reason: string,
    public entity?: Record<string, unknown>,
  ) {
    super(reason);
  }
}
class AlreadyApplied extends Error {}

async function assertDeviceAllowed(businessId: string, deviceId: string): Promise<void> {
  const existing = await prisma.device.findUnique({
    where: { businessId_deviceId: { businessId, deviceId } },
  });
  if (existing) return;
  const state = await getSubscriptionState(businessId);
  const maxDevices = state.limits?.maxDevices ?? null;
  if (maxDevices !== null) {
    const count = await prisma.device.count({ where: { businessId } });
    if (count >= maxDevices) {
      throw new ApiError(402, 'DEVICE_LIMIT', `Device limit reached (${count}/${maxDevices}). Upgrade your plan.`);
    }
  }
}

export async function getSyncStatus(businessId: string, deviceId: string) {
  const device = await prisma.device.findUnique({
    where: { businessId_deviceId: { businessId, deviceId } },
  });
  const status = syncIntervalStatus(device?.lastSyncAt ?? null, new Date(), config.policy.syncMaxIntervalDays);
  return {
    deviceId,
    lastSyncAt: device?.lastSyncAt ?? null,
    maxIntervalDays: config.policy.syncMaxIntervalDays,
    ...status,
  };
}

function clean(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function productUpdateData(p: Record<string, any>) {
  return clean({
    name: p.name,
    sku: p.sku,
    barcode: p.barcode,
    description: p.description,
    unit: p.unit,
    purchasePrice: p.purchasePrice,
    sellingPrice: p.sellingPrice,
    minStockLevel: p.minStockLevel,
    quantityOnHand: p.quantityOnHand,
    weightedAvgCost: p.weightedAvgCost,
    stockStatus: p.stockStatus ? normalizeStockStatus(p.stockStatus) : undefined,
    costStatus: p.costStatus ? normalizeCostStatus(p.costStatus) : undefined,
    stockCountedAt: p.stockCountedAt ? new Date(p.stockCountedAt) : undefined,
    expiryDate: p.expiryDate ? new Date(p.expiryDate) : undefined,
    batchNumber: p.batchNumber,
    isActive: p.isActive,
  });
}

async function applyOperation(
  tx: TxClient,
  businessId: string,
  userId: string | null,
  op: SyncOperation,
): Promise<Record<string, unknown> | undefined> {
  const ctx = { businessId, userId };
  const payload = (op.payload ?? {}) as Record<string, any>;

  switch (op.entity) {
    case 'product': {
      if (op.op === 'delete') {
        await tx.product.updateMany({
          where: { id: op.entityId, businessId },
          data: { deletedAt: new Date(), isActive: false },
        });
        return { id: op.entityId, deleted: true };
      }
      const existing = await tx.product.findFirst({ where: { id: op.entityId, businessId } });
      if (existing) {
        const updated = await tx.product.update({ where: { id: existing.id }, data: productUpdateData(payload) });
        return toPlain(updated);
      }
      const stockStatus = normalizeStockStatus(payload.stockStatus);
      const purchasePrice = Number(payload.purchasePrice ?? 0);
      const costStatus = payload.costStatus
        ? normalizeCostStatus(payload.costStatus)
        : purchasePrice > 0
          ? 'confirmed'
          : 'unknown';
      const quantityOnHand =
        !isKnownStockStatus(stockStatus) ? 0 : Number(payload.quantityOnHand ?? 0);
      const weightedAvgCost =
        costStatus === 'unknown'
          ? 0
          : Number(payload.weightedAvgCost ?? purchasePrice);
      const product = await tx.product.create({
        data: {
          id: op.entityId,
          businessId,
          name: payload.name ?? 'Unnamed product',
          sku: payload.sku,
          barcode: payload.barcode,
          unit: payload.unit ?? 'pcs',
          purchasePrice,
          sellingPrice: payload.sellingPrice ?? 0,
          minStockLevel: payload.minStockLevel ?? 0,
          quantityOnHand,
          weightedAvgCost,
          stockStatus,
          costStatus,
          stockCountedAt:
            isKnownStockStatus(stockStatus) && payload.stockCountedAt
              ? new Date(payload.stockCountedAt)
              : isKnownStockStatus(stockStatus)
                ? new Date()
                : null,
          expiryDate: payload.expiryDate ? new Date(payload.expiryDate) : undefined,
          aliases: Array.isArray(payload.aliases) && payload.aliases.length
            ? { create: (payload.aliases as string[]).map((alias) => ({ alias })) }
            : undefined,
        },
        include: { aliases: true },
      });
      if (isKnownStockStatus(stockStatus) && Number(product.quantityOnHand) !== 0) {
        await tx.stockMovement.create({
          data: {
            businessId,
            productId: product.id,
            type: 'OPENING',
            quantityDelta: product.quantityOnHand,
            balanceAfter: product.quantityOnHand,
            unitCost: product.weightedAvgCost,
            referenceType: 'PRODUCT',
            referenceId: product.id,
            clientId: `${op.clientId}:opening`,
            createdByUserId: userId,
          },
        });
      }
      return toPlain(product);
    }
    case 'customer': {
      const data = clean({
        name: payload.name,
        phone: payload.phone,
        email: payload.email,
        address: payload.address,
        creditLimit: payload.creditLimit,
        paymentDueDays: payload.paymentDueDays,
        notes: payload.notes,
      });
      const existing = await tx.customer.findFirst({ where: { id: op.entityId, businessId } });
      if (existing) {
        return toPlain(await tx.customer.update({ where: { id: existing.id }, data }));
      }
      return toPlain(
        await tx.customer.create({ data: { id: op.entityId, businessId, name: payload.name ?? 'Customer', ...data } }),
      );
    }
    case 'supplier': {
      const data = clean({
        name: payload.name,
        phone: payload.phone,
        email: payload.email,
        address: payload.address,
        notes: payload.notes,
      });
      const existing = await tx.supplier.findFirst({ where: { id: op.entityId, businessId } });
      if (existing) {
        return toPlain(await tx.supplier.update({ where: { id: existing.id }, data }));
      }
      return toPlain(
        await tx.supplier.create({ data: { id: op.entityId, businessId, name: payload.name ?? 'Supplier', ...data } }),
      );
    }
    case 'sale': {
      try {
        const { sale } = await applySale(tx, ctx, {
          ...payload,
          id: op.entityId,
          clientId: op.clientId,
        } as SaleInput);
        return toPlain(sale);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'INSUFFICIENT_STOCK') {
          const productId = (err.details as { productId?: string } | undefined)?.productId;
          const product = productId
            ? await tx.product.findFirst({ where: { id: productId, businessId } })
            : null;
          throw new ConflictError(err.message, product ? toPlain(product) : undefined);
        }
        throw err;
      }
    }
    case 'purchase': {
      const { purchase } = await applyPurchase(tx, ctx, {
        ...payload,
        id: op.entityId,
        clientId: op.clientId,
      } as PurchaseInput);
      return toPlain(purchase);
    }
    case 'payment': {
      if (payload.customerId) {
        const out = await applyCustomerPayment(tx, ctx, payload.customerId, {
          amount: payload.amount,
          method: payload.method,
          note: payload.note,
          reference: payload.reference,
          saleId: payload.saleId ?? null,
          clientId: op.clientId,
        });
        return toPlain(out.payment);
      }
      if (payload.supplierId) {
        const out = await applySupplierPayment(tx, ctx, payload.supplierId, {
          amount: payload.amount,
          method: payload.method,
          note: payload.note,
          reference: payload.reference,
          purchaseId: payload.purchaseId ?? null,
          clientId: op.clientId,
        });
        return toPlain(out.payment);
      }
      throw new ApiError(400, 'INVALID_PAYMENT', 'Payment needs a customerId or supplierId');
    }
    case 'expense': {
      const out = await applyExpense(tx, ctx, { ...payload, clientId: op.clientId } as never);
      return toPlain(out.expense);
    }
    case 'stock_adjustment': {
      const out = await applyStockAdjustment(tx, ctx, { ...payload, clientId: op.clientId } as never);
      return toPlain(out.movement);
    }
    case 'stock_transfer': {
      const out = await applyStockTransfer(tx, ctx, { ...payload, clientId: op.clientId } as never);
      return toPlain(out.transfer);
    }
    default:
      throw new ApiError(400, 'UNKNOWN_SYNC_ENTITY', `Unknown sync entity: ${op.entity}`);
  }
}

async function fetchEntity(businessId: string, entity: string, entityId: string) {
  switch (entity) {
    case 'product':
      return toPlain(await prisma.product.findFirst({ where: { id: entityId, businessId }, include: { aliases: true } }));
    case 'customer':
      return toPlain(await prisma.customer.findFirst({ where: { id: entityId, businessId } }));
    case 'supplier':
      return toPlain(await prisma.supplier.findFirst({ where: { id: entityId, businessId } }));
    case 'sale':
      return toPlain(await prisma.sale.findFirst({ where: { id: entityId, businessId }, include: { items: true, invoice: true } }));
    case 'purchase':
      return toPlain(await prisma.purchase.findFirst({ where: { id: entityId, businessId }, include: { items: true } }));
    case 'payment':
      return toPlain(await prisma.payment.findFirst({ where: { id: entityId, businessId } }));
    case 'expense':
      return toPlain(await prisma.expense.findFirst({ where: { id: entityId, businessId } }));
    default:
      return undefined;
  }
}

export async function pushSync(
  businessId: string,
  userId: string | null,
  body: { deviceId: string; operations: SyncOperation[] },
): Promise<SyncPushResponse> {
  await assertDeviceAllowed(businessId, body.deviceId);
  await prisma.device.upsert({
    where: { businessId_deviceId: { businessId, deviceId: body.deviceId } },
    create: { businessId, deviceId: body.deviceId, lastSyncAt: new Date(), lastSeenAt: new Date() },
    update: { lastSeenAt: new Date(), lastSyncAt: new Date() },
  });

  const results: SyncPushResult[] = [];

  for (const op of body.operations) {
    const prior = await prisma.syncRecord.findUnique({
      where: { businessId_clientId: { businessId, clientId: op.clientId } },
    });
    if (prior) {
      results.push({
        clientId: op.clientId,
        entityId: op.entityId,
        status: 'duplicate',
        entity: await fetchEntity(businessId, op.entity, op.entityId),
      });
      continue;
    }

    try {
      const entity = await prisma.$transaction(async (tx) => {
        const seen = await tx.syncRecord.findUnique({
          where: { businessId_clientId: { businessId, clientId: op.clientId } },
        });
        if (seen) throw new AlreadyApplied();
        const applied = await applyOperation(tx, businessId, userId, op);
        await tx.syncRecord.create({
          data: {
            businessId,
            deviceId: body.deviceId,
            clientId: op.clientId,
            entity: op.entity,
            status: 'applied',
          },
        });
        return applied;
      });
      results.push({ clientId: op.clientId, entityId: op.entityId, status: 'applied', entity });
    } catch (err) {
      if (err instanceof AlreadyApplied) {
        results.push({
          clientId: op.clientId,
          entityId: op.entityId,
          status: 'duplicate',
          entity: await fetchEntity(businessId, op.entity, op.entityId),
        });
        continue;
      }
      if (err instanceof ConflictError) {
        await prisma.syncRecord
          .create({
            data: {
              businessId,
              deviceId: body.deviceId,
              clientId: op.clientId,
              entity: op.entity,
              status: 'conflict',
              error: err.reason,
            },
          })
          .catch(() => undefined);
        results.push({
          clientId: op.clientId,
          entityId: op.entityId,
          status: 'conflict',
          reason: err.reason,
          entity: err.entity,
        });
        continue;
      }
      const message =
        err instanceof ApiError ? `${err.code}: ${err.message}` : err instanceof Error ? err.message : 'failed';
      results.push({ clientId: op.clientId, entityId: op.entityId, status: 'failed', reason: message });
    }
  }

  return { serverTime: new Date().toISOString(), results };
}

export async function pullSync(
  businessId: string,
  deviceId: string,
  since: string | null,
): Promise<SyncPullResponse> {
  await assertDeviceAllowed(businessId, deviceId);
  const serverNow = new Date();
  let sinceDate = since ? new Date(since) : new Date(0);
  if (Number.isNaN(sinceDate.getTime())) sinceDate = new Date(0);
  const updatedRange = { gt: sinceDate, lte: serverNow };
  const createdRange = { gt: sinceDate, lte: serverNow };

  const [products, customers, suppliers, sales, purchases, payments, expenses, stockMovements] =
    await Promise.all([
      prisma.product.findMany({ where: { businessId, updatedAt: updatedRange }, include: { aliases: true } }),
      prisma.customer.findMany({ where: { businessId, updatedAt: updatedRange } }),
      prisma.supplier.findMany({ where: { businessId, updatedAt: updatedRange } }),
      prisma.sale.findMany({ where: { businessId, updatedAt: updatedRange }, include: { items: true, invoice: true } }),
      prisma.purchase.findMany({ where: { businessId, updatedAt: updatedRange }, include: { items: true } }),
      prisma.payment.findMany({ where: { businessId, createdAt: createdRange } }),
      prisma.expense.findMany({ where: { businessId, createdAt: createdRange } }),
      prisma.stockMovement.findMany({ where: { businessId, createdAt: createdRange } }),
    ]);

  await prisma.device.upsert({
    where: { businessId_deviceId: { businessId, deviceId } },
    create: { businessId, deviceId, lastSyncAt: serverNow, lastSeenAt: serverNow },
    update: { lastSyncAt: serverNow, lastSeenAt: serverNow },
  });

  const cursor = serverNow.toISOString();
  return {
    serverTime: cursor,
    cursor,
    changes: {
      products: toPlain(products),
      customers: toPlain(customers),
      suppliers: toPlain(suppliers),
      sales: toPlain(sales),
      purchases: toPlain(purchases),
      payments: toPlain(payments),
      expenses: toPlain(expenses),
      stockMovements: toPlain(stockMovements),
    },
  };
}
