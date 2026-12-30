import { roundCost, roundMoney } from '@benixms/shared';
import { prisma } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { computeCorrectedProductCost, normalizeCostStatus } from './costing.js';
import { recomputeSaleCostSummary } from './inventory.service.js';

export interface CostCorrectionInput {
  unitCost: number;
  costStatus: 'confirmed' | 'estimated' | 'unknown';
  purchaseItemId?: string;
  effectiveDate?: string;
  note?: string;
  recalculateSales?: boolean;
}

export async function correctProductCost(
  businessId: string,
  productId: string,
  input: CostCorrectionInput,
  userId?: string | null,
) {
  return prisma.$transaction((tx) => correctProductCostTx(tx, businessId, productId, input, userId));
}

export async function correctProductCostTx(
  tx: any,
  businessId: string,
  productId: string,
  input: CostCorrectionInput,
  userId?: string | null,
) {
    const product = await tx.product.findFirst({ where: { id: productId, businessId, deletedAt: null } });
    if (!product) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');

    let purchaseItem: any = null;
    if (input.purchaseItemId) {
      purchaseItem = await tx.purchaseItem.findFirst({
        where: { id: input.purchaseItemId, productId, purchase: { businessId, deletedAt: null } },
        include: { purchase: { select: { id: true, number: true } } },
      });
      if (!purchaseItem) throw new ApiError(404, 'PURCHASE_ITEM_NOT_FOUND', 'Purchase batch not found');
    }

    const previous = {
      cost: purchaseItem ? Number(purchaseItem.landedUnitCost) : Number(product.purchasePrice),
      costStatus: purchaseItem ? purchaseItem.costStatus : product.costStatus,
      weightedAvgCost: Number(product.weightedAvgCost),
    };

    if (purchaseItem) {
      const unitCost = roundCost(input.unitCost);
      await tx.purchaseItem.update({
        where: { id: purchaseItem.id },
        data: {
          unitCost,
          landedUnitCost: unitCost,
          costStatus: normalizeCostStatus(input.costStatus),
          lineTotal: roundMoney(
            Number(purchaseItem.quantity) * unitCost - Number(purchaseItem.discount ?? 0),
          ),
        },
      });
    }

    const batches: { remainingQuantity: number | null; landedUnitCost: unknown; costStatus: string }[] =
      await tx.purchaseItem.findMany({
        where: { productId, purchase: { businessId, deletedAt: null } },
        select: { remainingQuantity: true, landedUnitCost: true, costStatus: true },
      });
    const corrected = computeCorrectedProductCost({
      stockStatus: product.stockStatus,
      unitCost: input.unitCost,
      costStatus: normalizeCostStatus(input.costStatus),
      correctingPurchaseBatch: Boolean(purchaseItem),
      batches: batches.map((b) => ({
        remainingQuantity: b.remainingQuantity === null ? null : Number(b.remainingQuantity),
        landedUnitCost: Number(b.landedUnitCost),
        costStatus: b.costStatus,
      })),
    });
    const nextWeightedAvg = corrected.weightedAvgCost;
    const nextProductCostStatus = corrected.costStatus;

    const updatedProduct = await tx.product.update({
      where: { id: productId },
      data: {
        weightedAvgCost: nextWeightedAvg,
        costStatus: nextProductCostStatus,
        purchasePrice: input.costStatus === 'unknown' ? product.purchasePrice : roundCost(input.unitCost),
      },
    });

    const history = await tx.productCostHistory.create({
      data: {
        businessId,
        productId,
        cost: roundCost(input.unitCost),
        sourcePurchaseId: purchaseItem?.purchase.id ?? null,
        sourcePurchaseItemId: purchaseItem?.id ?? null,
        verificationStatus: normalizeCostStatus(input.costStatus),
        effectiveDate: input.effectiveDate ? new Date(input.effectiveDate) : new Date(),
        note: input.note ?? 'Historical cost correction',
        createdByUserId: userId ?? null,
      },
    });

    const affectedSales: { saleId: string; number: string; previousStatus: string; newStatus: string }[] = [];
    if (input.recalculateSales && input.costStatus !== 'unknown') {
      const unknownItems = await tx.saleItem.findMany({
        where: { productId, costStatus: 'unknown', sale: { businessId, deletedAt: null } },
        include: { sale: { select: { id: true, number: true, costStatus: true } } },
      });
      const saleIds = new Set<string>();
      for (const item of unknownItems) {
        const unitCost = roundCost(input.unitCost);
        await tx.saleItem.update({
          where: { id: item.id },
          data: {
            unitCost,
            cogs: roundMoney(Number(item.quantity) * unitCost),
            costStatus: normalizeCostStatus(input.costStatus),
          },
        });
        saleIds.add(item.sale.id);
        affectedSales.push({
          saleId: item.sale.id,
          number: item.sale.number,
          previousStatus: item.sale.costStatus,
          newStatus: 'recalculated',
        });
      }
      for (const saleId of saleIds) {
        const summary = await recomputeSaleCostSummary(tx, saleId);
        for (const row of affectedSales) {
          if (row.saleId === saleId) row.newStatus = summary.costStatus;
        }
      }
    }

    const audit = await tx.auditLog.create({
      data: {
        businessId,
        userId: userId ?? undefined,
        action: 'product.cost_correction',
        entityType: 'Product',
        entityId: productId,
        metadata: {
          previous,
          new: {
            unitCost: roundCost(input.unitCost),
            costStatus: normalizeCostStatus(input.costStatus),
            purchaseItemId: input.purchaseItemId ?? null,
            note: input.note ?? null,
           effectiveDate: input.effectiveDate ?? null,
          },
          weightedAvgBefore: previous.weightedAvgCost,
          weightedAvgAfter: nextWeightedAvg,
          productCostStatusAfter: nextProductCostStatus,
          affectedSales,
        } as never,
      },
    });

    return { product: updatedProduct, history, affectedSales, auditLogId: audit.id };
}
