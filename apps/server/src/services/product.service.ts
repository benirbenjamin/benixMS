import type { CreateProductInput, Role } from '@benixms/shared';
import { prisma, type DbClient } from '../db.js';
import { ApiError } from '../lib/errors.js';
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
    products = products.filter((p) => Number(p.quantityOnHand) <= Number(p.minStockLevel));
  }
  return products.map(attachStockLevel);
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
  return attachStockLevel(product);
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
  // Enforce the plan's product limit.
  const state = await getSubscriptionState(businessId);
  const maxProducts = state.limits?.maxProducts ?? null;
  if (maxProducts !== null) {
    const count = await prisma.product.count({ where: { businessId, deletedAt: null } });
    if (count >= maxProducts) {
      throw new ApiError(402, 'PLAN_LIMIT', `Product limit reached (${count}/${maxProducts}). Upgrade your plan.`);
    }
  }

  if (input.sku) {
    const dup = await prisma.product.findFirst({ where: { businessId, sku: input.sku, deletedAt: null } });
    if (dup) throw new ApiError(409, 'DUPLICATE_SKU', `SKU ${input.sku} is already in use`);
  }

  return prisma.$transaction(async (tx) => {
    const categoryId = input.categoryId ?? (await resolveCategory(tx, businessId, input.categoryName));
    const brandId = input.brandId ?? (await resolveBrand(tx, businessId, input.brandName));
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
        purchasePrice: input.purchasePrice ?? 0,
        sellingPrice: input.sellingPrice ?? 0,
        minStockLevel: input.minStockLevel ?? 0,
        expiryDate: input.expiryDate ? new Date(input.expiryDate) : undefined,
        batchNumber: input.batchNumber,
        isActive: input.isActive ?? true,
        aliases: input.aliases?.length ? { create: input.aliases.map((alias) => ({ alias })) } : undefined,
      },
      include: productInclude,
    });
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
    return attachStockLevel(product);
  });
}

export async function updateProduct(
  businessId: string,
  productId: string,
  input: Record<string, unknown>,
) {
  const existing = await prisma.product.findFirst({ where: { id: productId, businessId, deletedAt: null } });
  if (!existing) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');

  return prisma.$transaction(async (tx) => {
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
    const product = await tx.product.update({
      where: { id: productId },
      data: {
        name: input.name as string | undefined,
        sku: input.sku as string | undefined,
        barcode: input.barcode as string | undefined,
        description: input.description as string | undefined,
        imageUrl: input.imageUrl as string | undefined,
        categoryId: input.categoryId as string | undefined,
        brandId: input.brandId as string | undefined,
        supplierId: input.supplierId as string | undefined,
        unit: input.unit as string | undefined,
        purchasePrice: input.purchasePrice as number | undefined,
        sellingPrice: input.sellingPrice as number | undefined,
        minStockLevel: input.minStockLevel as number | undefined,
        expiryDate: input.expiryDate ? new Date(input.expiryDate as string) : undefined,
        batchNumber: input.batchNumber as string | undefined,
        isActive: input.isActive as boolean | undefined,
      },
      include: productInclude,
    });
    return attachStockLevel(product);
  });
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
