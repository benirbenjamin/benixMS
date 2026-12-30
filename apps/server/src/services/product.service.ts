import { roundMoney, type CostStatus, type CreateProductInput, type StockStatus } from '@benixms/shared';
import { prisma, type DbClient, type TxClient } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { isKnownStockStatus, normalizeStockStatus } from './costing.js';
import { getSubscriptionState } from './subscription.service.js';

const productInclude = {
  category: true,
  brand: true,
  supplier: { select: { id: true, name: true } },
  aliases: true,
} as const;

export interface ListProductsQuery {
  search?: string;
  categoryId?: string;
  barcode?: string;
  lowStock?: boolean;
  active?: boolean;
  take?: number;
  skip?: number;
}

export async function listProducts(businessId: string, query: ListProductsQuery = {}) {
  const where: Record<string, unknown> = { businessId, deletedAt: null };
  if (query.active !== false) where.isActive = true;
  if (query.categoryId) where.categoryId = query.categoryId;
  if (query.barcode) where.barcode = query.barcode;
  if (query.search) {
    where.OR = [
      { name: { contains: query.search, mode: 'insensitive' } },
      { sku: { contains: query.search, mode: 'insensitive' } },
      { barcode: { contains: query.search, mode: 'insensitive' } },
      { aliases: { some: { alias: { contains: query.search, mode: 'insensitive' } } } },
    ];
  }
  let products = await prisma.product.findMany({
    where: where as never,
    include: productInclude,
    orderBy: { name: 'asc' },
    take: query.take ?? 200,
    skip: query.skip ?? 0,
  });
  if (query.lowStock) {
    products = products.filter(
      (p) =>
        isKnownStockStatus(p.stockStatus) && Number(p.quantityOnHand) <= Number(p.minStockLevel),
    );
  }
  const ids = products.map((p) => p.id);
  const conversions = ids.length
    ? await prisma.unitConversion.findMany({ where: { businessId, productId: { in: ids } } })
    : [];
  const byProduct = new Map<string, typeof conversions>();
  for (const c of conversions) {
    if (!c.productId) continue;
    const list = byProduct.get(c.productId) ?? [];
    list.push(c);
    byProduct.set(c.productId, list);
  }
  return products.map((p) => ({ ...attachStockLevel(p), conversions: byProduct.get(p.id) ?? [] }));
}

function attachStockLevel<T extends { quantityOnHand: unknown; minStockLevel: unknown }>(p: T) {
  const qty = Number(p.quantityOnHand);
  const min = Number(p.minStockLevel);
  const level = qty <= 0 ? 'out' : qty <= min ? 'low' : 'ok';
  return { ...p, stockLevel: level };
}

export async function getProduct(businessId: string, productId: string) {
  const product = await prisma.product.findFirst({
    where: { id: productId, businessId, deletedAt: null },
    include: productInclude,
  });
  if (!product) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  const conversions = await prisma.unitConversion.findMany({ where: { businessId, productId } });
  return { ...attachStockLevel(product), conversions };
}

/** Find products matching a free-text name across name, aliases, SKU and barcode. */
export async function findMatchingProducts(businessId: string, term: string, client: DbClient = prisma) {
  const q = term.trim();
  if (!q) return [];
  return client.product.findMany({
    where: {
      businessId,
      deletedAt: null,
      isActive: true,
      OR: [
        { name: { contains: q, mode: 'insensitive' } },
        { sku: { contains: q, mode: 'insensitive' } },
        { barcode: { contains: q, mode: 'insensitive' } },
        { aliases: { some: { alias: { contains: q, mode: 'insensitive' } } } },
      ],
    },
    include: productInclude,
    take: 20,
  });
}

async function resolveCategory(tx: DbClient, businessId: string, name?: string) {
  if (!name) return undefined;
  const existing = await tx.category.findFirst({ where: { businessId, name: { equals: name, mode: 'insensitive' } } });
  if (existing) return existing.id;
  const created = await tx.category.create({ data: { businessId, name } });
  return created.id;
}

async function resolveBrand(tx: DbClient, businessId: string, name?: string) {
  if (!name) return undefined;
  const existing = await tx.brand.findFirst({ where: { businessId, name: { equals: name, mode: 'insensitive' } } });
  if (existing) return existing.id;
  const created = await tx.brand.create({ data: { businessId, name } });
  return created.id;
}

export async function createProduct(
  businessId: string,
  input: CreateProductInput & { categoryName?: string; brandName?: string },
) {
  return prisma.$transaction((tx) => createProductTx(tx, businessId, input));
}

export async function createProductTx(
  tx: TxClient,
  businessId: string,
  input: CreateProductInput & { categoryName?: string; brandName?: string },
) {
  // Enforce the plan's product limit.
  const state = await getSubscriptionState(businessId, tx);
  const maxProducts = state.limits?.maxProducts ?? null;
  if (maxProducts !== null) {
    const count = await tx.product.count({ where: { businessId, deletedAt: null } });
    if (count >= maxProducts) {
      throw new ApiError(402, 'PLAN_LIMIT', `Product limit reached (${count}/${maxProducts}). Upgrade your plan.`);
    }
  }

  if (input.sku) {
    const dup = await tx.product.findFirst({ where: { businessId, sku: input.sku, deletedAt: null } });
    if (dup) throw new ApiError(409, 'DUPLICATE_SKU', `SKU ${input.sku} is already in use`);
  }

  {
    const categoryId =
      input.categoryId ??
      (input.categoryName?.trim() ? await resolveCategory(tx, businessId, input.categoryName.trim()) : undefined);
    const brandId =
      input.brandId ??
      (input.brandName?.trim() ? await resolveBrand(tx, businessId, input.brandName.trim()) : undefined);
    const hasPurchasePrice = input.purchasePrice !== undefined;
    const purchasePrice = Number(input.purchasePrice ?? 0);
    const costStatus: CostStatus =
      input.costStatus ?? (hasPurchasePrice && purchasePrice > 0 ? 'confirmed' : 'unknown');
    const stockStatus: StockStatus =
      input.stockStatus ??
      (input.quantityOnHand === undefined
        ? 'known'
        : Number(input.quantityOnHand) > 0
          ? 'known'
          : 'out_of_stock');
    const quantityOnHand =
      stockStatus === 'not_counted' || stockStatus === 'out_of_stock'
        ? 0
        : Number(input.quantityOnHand ?? 0);
    const counted = isKnownStockStatus(stockStatus) && input.quantityOnHand !== undefined;
    const product = await tx.product.create({
      data: {
        businessId,
        name: input.name,
        sku: input.sku,
        barcode: input.barcode,
        description: input.description,
        imageUrl: input.imageUrl,
        categoryId,
        brandId,
        supplierId: input.supplierId,
        unit: input.unit || 'pcs',
        purchasePrice: costStatus === 'unknown' && !hasPurchasePrice ? 0 : purchasePrice,
        sellingPrice: input.sellingPrice ?? 0,
        minStockLevel: input.minStockLevel ?? 0,
        quantityOnHand,
        weightedAvgCost: costStatus === 'unknown' ? 0 : purchasePrice,
        stockStatus,
        costStatus,
        stockCountedAt: counted ? new Date() : null,
        expiryDate: input.expiryDate ? new Date(input.expiryDate) : undefined,
        batchNumber: input.batchNumber,
        isActive: input.isActive ?? true,
        aliases: input.aliases?.length ? { create: input.aliases.map((alias) => ({ alias })) } : undefined,
      },
      include: productInclude,
    });
    if (costStatus !== 'unknown' && (hasPurchasePrice || purchasePrice > 0)) {
      await tx.productCostHistory.create({
        data: {
          businessId,
          productId: product.id,
          cost: purchasePrice,
          verificationStatus: costStatus,
          note: 'Initial product registration cost',
        },
      });
    }
    if (input.conversions?.length) {
      await tx.unitConversion.createMany({
        data: input.conversions.map((c) => ({
          businessId,
          productId: product.id,
          fromUnit: c.fromUnit,
          toUnit: c.toUnit,
          factor: c.factor,
        })),
      });
    }
    const conversions = await tx.unitConversion.findMany({ where: { productId: product.id } });
    return { ...attachStockLevel(product), conversions };
  }
}

export async function updateProduct(
  businessId: string,
  productId: string,
  input: Record<string, unknown>,
) {
  return prisma.$transaction((tx) => updateProductTx(tx, businessId, productId, input));
}

export async function updateProductTx(
  tx: TxClient,
  businessId: string,
  productId: string,
  input: Record<string, unknown>,
) {
  const existing = await tx.product.findFirst({ where: { id: productId, businessId, deletedAt: null } });
  if (!existing) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');

  {
    const categoryId =
      (input.categoryId as string | undefined) ?? (typeof input.categoryName === 'string' && input.categoryName.trim()
        ? await resolveCategory(tx, businessId, input.categoryName.trim())
        : undefined);
    const brandId =
      (input.brandId as string | undefined) ?? (typeof input.brandName === 'string' && input.brandName.trim()
        ? await resolveBrand(tx, businessId, input.brandName.trim())
        : undefined);
    if (Array.isArray(input.aliases)) {
      await tx.productAlias.deleteMany({ where: { productId } });
      if (input.aliases.length > 0) {
        await tx.productAlias.createMany({
          data: (input.aliases as string[]).map((alias) => ({ productId, alias })),
        });
      }
    }
    if (Array.isArray(input.conversions)) {
      await tx.unitConversion.deleteMany({ where: { productId, businessId } });
      await tx.unitConversion.createMany({
        data: (input.conversions as { fromUnit: string; toUnit: string; factor: number }[]).map((c) => ({
          businessId,
          productId,
          fromUnit: c.fromUnit,
          toUnit: c.toUnit,
          factor: c.factor,
        })),
      });
    }
    const nextStockStatus = input.stockStatus ? normalizeStockStatus(input.stockStatus as string) : undefined;
    const nextCostStatus = input.costStatus as CostStatus | undefined;
    const nextPurchasePrice =
      input.purchasePrice !== undefined ? Number(input.purchasePrice) : undefined;
    const nextQuantity =
      nextStockStatus === 'out_of_stock' || nextStockStatus === 'not_counted'
        ? 0
        : input.quantityOnHand !== undefined
          ? Number(input.quantityOnHand)
          : undefined;
    const stockCountedAt =
      nextStockStatus && (nextStockStatus === 'known' || nextStockStatus === 'out_of_stock')
        ? new Date()
        : nextStockStatus === 'not_counted'
          ? null
          : undefined;
    const product = await tx.product.update({
      where: { id: productId },
      data: {
        name: input.name as string | undefined,
        sku: input.sku as string | undefined,
        barcode: input.barcode as string | undefined,
        description: input.description as string | undefined,
        imageUrl: input.imageUrl as string | undefined,
        categoryId,
        brandId,
        supplierId: input.supplierId as string | undefined,
        unit: input.unit as string | undefined,
        purchasePrice: nextPurchasePrice,
        sellingPrice: input.sellingPrice as number | undefined,
        minStockLevel: input.minStockLevel as number | undefined,
        quantityOnHand: nextQuantity,
        stockStatus: nextStockStatus,
        stockCountedAt,
        costStatus: nextCostStatus,
        weightedAvgCost:
          nextCostStatus === undefined
            ? undefined
            : nextCostStatus === 'unknown'
              ? 0
              : nextPurchasePrice ?? existing.weightedAvgCost,
        expiryDate: input.expiryDate ? new Date(input.expiryDate as string) : undefined,
        batchNumber: input.batchNumber as string | undefined,
        isActive: input.isActive as boolean | undefined,
      },
      include: productInclude,
    });
    if (nextCostStatus !== undefined || nextPurchasePrice !== undefined) {
      const cost = nextPurchasePrice ?? Number(existing.purchasePrice);
      await tx.productCostHistory.create({
        data: {
          businessId,
          productId,
          cost,
          verificationStatus: nextCostStatus ?? existing.costStatus,
          note: 'Cost updated from product edit',
        },
      });
    }
    const conversions = await tx.unitConversion.findMany({ where: { productId } });
    return { ...attachStockLevel(product), conversions };
  }
}

export async function updateProductStockStatus(
  businessId: string,
  productId: string,
  input: { stockStatus: StockStatus; quantity?: number; reason?: string; note?: string },
  userId?: string | null,
) {
  return prisma.$transaction((tx) => applyProductStockStatusTx(tx, businessId, productId, input, userId));
}

export async function applyProductStockStatusTx(
  tx: TxClient,
  businessId: string,
  productId: string,
  input: { stockStatus: StockStatus; quantity?: number; reason?: string; note?: string },
  userId?: string | null,
) {
    const existing = await tx.product.findFirst({ where: { id: productId, businessId, deletedAt: null } });
    if (!existing) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    const status = normalizeStockStatus(input.stockStatus);
    const previousStatus = normalizeStockStatus(existing.stockStatus);
    const previousQty = Number(existing.quantityOnHand);
    let nextQty = previousQty;
    let delta = 0;
    let stockCountedAt: Date | null | undefined = undefined;
    let note = input.note;

    if (status === 'known') {
      if (input.quantity === undefined) {
        throw new ApiError(400, 'QUANTITY_REQUIRED', 'A confirmed stock count requires a quantity');
      }
      nextQty = roundMoney(Number(input.quantity));
      const knownBefore = isKnownStockStatus(previousStatus);
      delta = roundMoney(nextQty - (knownBefore ? (previousStatus === 'out_of_stock' ? 0 : previousQty) : 0));
      stockCountedAt = new Date();
      if (!note) note = knownBefore ? 'Physical stock count' : 'Initial stock count (previous stock unknown)';
    } else if (status === 'out_of_stock') {
      nextQty = 0;
      const knownBefore = isKnownStockStatus(previousStatus);
      delta = knownBefore ? roundMoney(-(previousStatus === 'out_of_stock' ? 0 : previousQty)) : 0;
      stockCountedAt = new Date();
      if (!note) note = 'Marked as out of stock';
    } else if (status === 'not_counted') {
      nextQty = 0;
      stockCountedAt = null;
      if (!note) note = 'Stock quantity marked as unknown';
    } else {
      stockCountedAt = null;
    }

    const product = await tx.product.update({
      where: { id: productId },
      data: { stockStatus: status, quantityOnHand: nextQty, stockCountedAt },
    });

    if (status === 'known' || status === 'out_of_stock' || (status !== 'not_counted' && delta !== 0)) {
      if (delta !== 0 || status === 'known' || status === 'out_of_stock') {
        await tx.stockMovement.create({
          data: {
            businessId,
            productId,
            branchId: null,
            type: 'ADJUSTMENT',
            quantityDelta: delta,
            balanceAfter: nextQty,
            unitCost: existing.costStatus === 'unknown' ? null : existing.weightedAvgCost,
            reason: input.reason ?? 'COUNT_CORRECTION',
            note: note ?? 'Stock status update',
            referenceType: 'STOCK_COUNT',
            referenceId: productId,
            createdByUserId: userId ?? null,
          },
        });
      }
    }
    return { ...product, previousStatus, previousQuantity: previousQty };
}

export async function deleteProduct(businessId: string, productId: string) {
  const existing = await prisma.product.findFirst({ where: { id: productId, businessId, deletedAt: null } });
  if (!existing) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  await prisma.product.update({
    where: { id: productId },
    data: { deletedAt: new Date(), isActive: false },
  });
  return { ok: true };
}

export async function listCategories(businessId: string) {
  return prisma.category.findMany({ where: { businessId }, orderBy: { name: 'asc' } });
}

export async function createCategory(businessId: string, name: string) {
  return prisma.category.upsert({
    where: { businessId_name: { businessId, name } },
    create: { businessId, name },
    update: {},
  });
}
