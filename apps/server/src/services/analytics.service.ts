import { roundMoney } from '@benixms/shared';
import { prisma, type DbClient } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { resolvePeriod } from '../lib/periods.js';
import { buildPurchaseCostAnalytics, type PurchaseCostAnalytics, type PurchaseCostHistoryEntry } from './costing.js';

export async function getProductPurchaseCostAnalytics(
  businessId: string,
  productId: string,
  client: DbClient = prisma,
): Promise<{ product: Record<string, unknown> } & PurchaseCostAnalytics> {
  const [product, business] = await Promise.all([
    client.product.findFirst({ where: { id: productId, businessId, deletedAt: null } }),
    client.business.findUnique({ where: { id: businessId }, select: { currency: true } }),
  ]);
  if (!product) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  const items = await client.purchaseItem.findMany({
    where: { productId, purchase: { businessId, deletedAt: null } },
    include: {
      purchase: {
        select: {
          id: true,
          number: true,
          purchaseDate: true,
          supplierId: true,
          supplier: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { purchase: { purchaseDate: 'asc' } },
  });
  let rawEntries: PurchaseCostHistoryEntry[] = items.map((it) => ({
    cost: Number(it.landedUnitCost) > 0 ? Number(it.landedUnitCost) : Number(it.unitCost),
    quantity: Number(it.quantity),
    purchaseDate: it.purchase.purchaseDate,
    supplierId: it.purchase.supplierId,
    supplierName: it.purchase.supplier?.name ?? null,
    costStatus: it.costStatus,
    purchaseId: it.purchase.id,
    purchaseItemId: it.id,
  }));
  if (rawEntries.length === 0) {
    const history = await client.productCostHistory.findMany({
      where: { businessId, productId },
      orderBy: { effectiveDate: 'asc' },
    });
    rawEntries = history.map((h) => ({
      cost: Number(h.cost),
      quantity: 0,
      purchaseDate: h.effectiveDate,
      costStatus: h.verificationStatus,
      purchaseId: h.sourcePurchaseId,
      purchaseItemId: h.sourcePurchaseItemId,
    }));
  }
  const analytics = buildPurchaseCostAnalytics(rawEntries, {
    sellingPrice: Number(product.sellingPrice),
    currency: business?.currency ?? 'RWF',
  });
  return {
    product: {
      id: product.id,
      name: product.name,
      unit: product.unit,
      sellingPrice: Number(product.sellingPrice),
      purchasePrice: Number(product.purchasePrice),
      weightedAvgCost: Number(product.weightedAvgCost),
      costStatus: product.costStatus,
      stockStatus: product.stockStatus,
      quantityOnHand: Number(product.quantityOnHand),
      minStockLevel: Number(product.minStockLevel),
      stockCountedAt: product.stockCountedAt,
      category: product.categoryId,
      brand: product.brandId,
    },
    ...analytics,
  };
}

export async function getProductProfitAnalytics(
  businessId: string,
  productId: string,
  opts: { period?: string; from?: string; to?: string } = {},
  client: DbClient = prisma,
) {
  const product = await client.product.findFirst({ where: { id: productId, businessId, deletedAt: null } });
  if (!product) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  const range = resolvePeriod(opts.period ?? 'this_month', opts.from, opts.to);
  const items = await client.saleItem.findMany({
    where: {
      productId,
      sale: { businessId, deletedAt: null, createdAt: { gte: range.from, lte: range.to } },
    },
    select: { quantity: true, lineTotal: true, cogs: true, costStatus: true },
  });
  let quantitySold = 0;
  let revenue = 0;
  let confirmedRevenue = 0;
  let estimatedRevenue = 0;
  let unknownCostRevenue = 0;
  let confirmedCogs = 0;
  let estimatedCogs = 0;
  let unknownCostSales = 0;
  let estimatedCostSales = 0;
  for (const it of items) {
    const status = it.costStatus === 'unknown' ? 'unknown' : it.costStatus === 'estimated' ? 'estimated' : 'confirmed';
    const rev = Number(it.lineTotal);
    quantitySold = roundMoney(quantitySold + Number(it.quantity));
    revenue = roundMoney(revenue + rev);
    if (status === 'unknown') {
      unknownCostRevenue = roundMoney(unknownCostRevenue + rev);
      unknownCostSales++;
    } else if (status === 'estimated') {
      estimatedRevenue = roundMoney(estimatedRevenue + rev);
      estimatedCogs = roundMoney(estimatedCogs + Number(it.cogs));
      estimatedCostSales++;
    } else {
      confirmedRevenue = roundMoney(confirmedRevenue + rev);
      confirmedCogs = roundMoney(confirmedCogs + Number(it.cogs));
    }
  }
  const purchase = await getProductPurchaseCostAnalytics(businessId, productId, client);
  return {
    period: range,
    product: purchase.product,
    quantitySold,
    revenue,
    confirmedRevenue,
    estimatedRevenue,
    unknownCostRevenue,
    confirmedCogs,
    estimatedCogs,
    confirmedGrossProfit: roundMoney(confirmedRevenue - confirmedCogs),
    estimatedGrossProfit: roundMoney(estimatedRevenue - estimatedCogs),
    unknownCostSales,
    estimatedCostSales,
    profitCompleteness:
      unknownCostRevenue > 0 ? 'incomplete' : estimatedRevenue > 0 ? 'estimated' : 'complete',
    latestPurchaseCost: purchase.latestCost,
    previousPurchaseCost: purchase.previousCost,
    highestPurchaseCost: purchase.highestCost,
    lowestPurchaseCost: purchase.lowestCost,
    averagePurchaseCost: purchase.averageCost,
    averagePurchaseCostStatus: purchase.averageCostStatus,
    purchasePriceHistory: purchase.entries,
    purchasePriceChanges: purchase.changes,
    supplierPrices: purchase.suppliers,
    marginImpact: purchase.marginImpact,
    insight: purchase.insight,
  };
}

export async function getIncompleteRecords(businessId: string, client: DbClient = prisma) {
  const [products, unknownSales] = await Promise.all([
    client.product.findMany({
      where: {
        businessId,
        deletedAt: null,
        OR: [
          { stockStatus: { in: ['not_counted', 'partially_counted'] } },
          { costStatus: { in: ['unknown', 'estimated'] } },
        ],
      },
      select: {
        id: true,
        name: true,
        unit: true,
        stockStatus: true,
        costStatus: true,
        quantityOnHand: true,
        weightedAvgCost: true,
        purchasePrice: true,
        stockCountedAt: true,
      },
      orderBy: { name: 'asc' },
      take: 200,
    }),
    client.sale.findMany({
      where: { businessId, deletedAt: null, costStatus: 'unknown' },
      select: {
        id: true,
        number: true,
        total: true,
        unknownCostRevenue: true,
        createdAt: true,
        items: { select: { id: true, productId: true, productName: true, quantity: true, costStatus: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
  ]);
  return { products, unknownCostSales: unknownSales };
}
