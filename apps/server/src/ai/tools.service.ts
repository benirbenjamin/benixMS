import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  aiToolDescriptions,
  aiToolSchemas,
  convertQuantity,
  hasPermission,
  roundMoney,
  SYNC,
  type AiToolName,
  type Permission,
  type Role,
} from '@benixms/shared';
import { prisma } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { resolvePeriod } from '../lib/periods.js';
import {
  getIncompleteRecords,
  getProductProfitAnalytics,
  getProductPurchaseCostAnalytics,
} from '../services/analytics.service.js';
import { findMatchingProducts } from '../services/product.service.js';
import {
  getBestSelling,
  getCustomerDebts,
  getExpiringProducts,
  getLowStockProducts,
  getPeriodReport,
  getProfitSummary,
  getSalesSummary,
  getSupplierBalances,
  getTrendingProducts,
} from '../services/report.service.js';
import { getSubscriptionState } from '../services/subscription.service.js';
import type { ChatMessage, ToolDefinition } from './deepseek.js';
import { zodToJsonSchema } from 'zod-to-json-schema';

export interface DraftWithToken {
  draft: Record<string, unknown>;
  confirmToken: string;
}

export interface AiToolContext {
  businessId: string;
  businessName: string;
  currency: string;
  language: string;
  userId: string;
  role: Role;
  customPermissions: string[];
  conversationId: string;
  onDraft: (d: DraftWithToken) => void;
}

export interface ToolRunResult {
  ok: boolean;
  data?: unknown;
  error?: string;
}

export function buildToolDefinitions(): ToolDefinition[] {
  return (Object.keys(aiToolSchemas) as AiToolName[]).map((name) => ({
    type: 'function' as const,
    function: {
      name,
      description: aiToolDescriptions[name],
      parameters: zodToJsonSchema(aiToolSchemas[name], {
        target: 'jsonSchema7',
        $refStrategy: 'none',
      }) as Record<string, unknown>,
    },
  }));
}

function hasAny(ctx: AiToolContext, perms: Permission[]): boolean {
  return perms.some((p) => hasPermission(ctx.role, p, ctx.customPermissions));
}

function requiredPermission(name: AiToolName, args: Record<string, unknown>): Permission[] | null {
  switch (name) {
    case 'search_products':
    case 'get_product_details':
    case 'get_stock_balance':
    case 'get_low_stock_products':
    case 'get_expiring_products':
    case 'get_product_cost_history':
      return ['product.view', 'stock.view'];
    case 'get_sales_summary':
    case 'list_invoices':
      return ['sale.view', 'report.view'];
    case 'get_profit_summary':
    case 'get_trending_products':
    case 'get_business_report':
    case 'get_product_profit':
    case 'get_incomplete_records':
      return ['report.view'];
    case 'create_stock_status_draft':
      return ['product.update', 'stock.adjust'];
    case 'create_cost_correction_draft':
      return ['product.update', 'purchase.price_edit'];
    case 'update_product_draft':
      return ['product.update'];
    case 'get_customer_debts':
    case 'get_customer_balance':
      return ['customer.view'];
    case 'get_supplier_balances':
      return ['supplier.view'];
    case 'get_subscription_status':
      return ['business.view'];
    case 'create_sale_draft':
      return ['sale.create'];
    case 'create_purchase_draft':
      return ['purchase.create'];
    case 'create_payment_draft':
      return [args.counterpartyType === 'supplier' ? 'supplier.payment' : 'customer.payment'];
    case 'create_expense_draft':
      return ['expense.create'];
    case 'create_product':
      return ['product.create'];
    case 'create_customer':
      return ['customer.create'];
    case 'create_supplier':
      return ['supplier.create'];
    default:
      return ['ai.use'];
  }
}

class NeedsClarification extends Error {
  data: unknown;
  constructor(data: unknown) {
    super('needs_clarification');
    this.data = data;
  }
}

async function convertForProduct(
  businessId: string,
  product: { id: string; name: string; unit: string },
  qty: number,
  unit?: string,
): Promise<number> {
  if (!unit || unit.toLowerCase() === product.unit.toLowerCase()) return qty;
  const rows = await prisma.unitConversion.findMany({
    where: { businessId, OR: [{ productId: product.id }, { productId: null }] },
  });
  const res = convertQuantity(
    qty,
    unit,
    product.unit,
    rows.map((r) => ({ fromUnit: r.fromUnit, toUnit: r.toUnit, factor: Number(r.factor) })),
  );
  if (res === null) {
    throw new NeedsClarification({
      needsClarification: true,
      reason: 'unit_conversion_missing',
      message: `No conversion from "${unit}" to ${product.unit} for ${product.name}. Ask the user or use ${product.unit}.`,
      product: { productId: product.id, name: product.name, unit: product.unit },
    });
  }
  return res;
}

interface ResolvedProduct {
  id: string;
  name: string;
  unit: string;
  sellingPrice: number;
  weightedAvgCost: number;
  quantityOnHand: number;
  stockStatus: string;
  costStatus: string;
}

async function resolveProductRef(
  businessId: string,
  ref: { productId?: string; productName?: string },
): Promise<{ product: ResolvedProduct }> {
  if (ref.productId) {
    const product = await prisma.product.findFirst({ where: { id: ref.productId, businessId, deletedAt: null } });
    if (!product) {
      throw new NeedsClarification({
        needsClarification: true,
        reason: 'product_not_found',
        message: `Product id ${ref.productId} was not found in this business.`,
      });
    }
    return { product: castProduct(product) };
  }
  if (!ref.productName) {
    throw new NeedsClarification({ needsClarification: true, reason: 'missing_product', message: 'Which product do you mean?' });
  }
  const matches = await findMatchingProducts(businessId, ref.productName);
  if (matches.length === 0) {
    throw new NeedsClarification({
      needsClarification: true,
      reason: 'product_not_found',
      productName: ref.productName,
      message: `No product matches "${ref.productName}". Ask the user for the exact product or offer to create it.`,
    });
  }
  if (matches.length > 1) {
    throw new NeedsClarification({
      needsClarification: true,
      reason: 'multiple_products',
      productName: ref.productName,
      matches: matches.map((m) => ({
        productId: m.id,
        name: m.name,
        unit: m.unit,
        sellingPrice: Number(m.sellingPrice),
        stock: Number(m.quantityOnHand),
      })),
      message: 'Several products match. Ask the user which one they mean.',
    });
  }
  return { product: castProduct(matches[0]!) };
}

function castProduct(p: {
  id: string;
  name: string;
  unit: string;
  sellingPrice: unknown;
  weightedAvgCost: unknown;
  quantityOnHand: unknown;
  stockStatus?: string | null;
  costStatus?: string | null;
}) {
  return {
    id: p.id,
    name: p.name,
    unit: p.unit,
    sellingPrice: Number(p.sellingPrice),
    weightedAvgCost: Number(p.weightedAvgCost),
    quantityOnHand: Number(p.quantityOnHand),
    stockStatus: p.stockStatus ?? 'known',
    costStatus: p.costStatus ?? 'unknown',
  };
}

async function resolveCustomer(businessId: string, ref: { customerId?: string; customerName?: string }) {
  if (ref.customerId) {
    const c = await prisma.customer.findFirst({ where: { id: ref.customerId, businessId } });
    if (!c) throw new NeedsClarification({ needsClarification: true, reason: 'customer_not_found', message: 'Customer not found.' });
    return c;
  }
  if (!ref.customerName) return null;
  const matches = await prisma.customer.findMany({
    where: { businessId, name: { contains: ref.customerName, mode: 'insensitive' } },
    take: 10,
  });
  if (matches.length === 0) {
    throw new NeedsClarification({
      needsClarification: true,
      reason: 'customer_not_found',
      customerName: ref.customerName,
      message: `No customer matches "${ref.customerName}". Ask the user or offer to create the customer.`,
    });
  }
  if (matches.length > 1) {
    throw new NeedsClarification({
      needsClarification: true,
      reason: 'multiple_customers',
      matches: matches.map((c) => ({ customerId: c.id, name: c.name, phone: c.phone })),
      message: 'Several customers match. Ask the user which one.',
    });
  }
  return matches[0]!;
}

async function resolveSupplier(businessId: string, ref: { supplierId?: string; supplierName?: string }) {
  if (ref.supplierId) {
    const s = await prisma.supplier.findFirst({ where: { id: ref.supplierId, businessId } });
    if (!s) throw new NeedsClarification({ needsClarification: true, reason: 'supplier_not_found', message: 'Supplier not found.' });
    return s;
  }
  if (!ref.supplierName) return null;
  const matches = await prisma.supplier.findMany({
    where: { businessId, name: { contains: ref.supplierName, mode: 'insensitive' } },
    take: 10,
  });
  if (matches.length === 0) {
    throw new NeedsClarification({
      needsClarification: true,
      reason: 'supplier_not_found',
      supplierName: ref.supplierName,
      message: `No supplier matches "${ref.supplierName}". Ask the user or offer to create the supplier.`,
    });
  }
  if (matches.length > 1) {
    throw new NeedsClarification({
      needsClarification: true,
      reason: 'multiple_suppliers',
      matches: matches.map((s) => ({ supplierId: s.id, name: s.name, phone: s.phone })),
      message: 'Several suppliers match. Ask the user which one.',
    });
  }
  return matches[0]!;
}

async function persistDraft(ctx: AiToolContext, kind: string, payload: Record<string, unknown>) {
  const id = randomUUID();
  const confirmToken = randomBytes(24).toString('hex');
  const confirmTokenHash = createHash('sha256').update(confirmToken).digest('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SYNC.AI_DRAFT_TTL_MINUTES * 60 * 1000);
  const draft = {
    ...payload,
    id,
    kind,
    status: 'pending',
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };
  await prisma.aiDraft.create({
    data: {
      id,
      businessId: ctx.businessId,
      conversationId: ctx.conversationId,
      userId: ctx.userId,
      kind,
      status: 'PENDING',
      payload: draft as never,
      confirmTokenHash,
      expiresAt,
    },
  });
  ctx.onDraft({ draft, confirmToken });
  return draft;
}

export async function executeTool(
  ctx: AiToolContext,
  name: AiToolName,
  rawArgs: Record<string, unknown>,
): Promise<ToolRunResult> {
  const schema = aiToolSchemas[name];
  if (!schema) return { ok: false, error: `Unknown tool: ${name}` };
  const parsedResult = schema.safeParse(rawArgs ?? {});
  if (!parsedResult.success) {
    return { ok: false, error: `Invalid arguments: ${JSON.stringify(parsedResult.error.flatten().fieldErrors)}` };
  }
  const args = parsedResult.data as Record<string, any>;
  const perms = requiredPermission(name, args);
  if (perms && !hasAny(ctx, perms)) {
    return {
      ok: false,
      error: `You do not have permission to perform this action (requires ${perms.join(' or ')}). Tell the user they are not authorized.`,
    };
  }

  try {
    return { ok: true, data: await runTool(ctx, name, args) };
  } catch (err) {
    if (err instanceof NeedsClarification) {
      return { ok: true, data: err.data };
    }
    if (err instanceof ApiError) {
      return { ok: false, error: `${err.code}: ${err.message}` };
    }
    throw err;
  }
}

async function runTool(ctx: AiToolContext, name: AiToolName, args: Record<string, any>): Promise<unknown> {
  const businessId = ctx.businessId;
  switch (name) {
    case 'search_products': {
      const matches = await findMatchingProducts(businessId, args.query);
      return {
        products: matches.map((p) => ({
          productId: p.id,
          name: p.name,
          unit: p.unit,
          sellingPrice: Number(p.sellingPrice),
          purchasePrice: p.costStatus === 'unknown' ? null : Number(p.purchasePrice),
          stock: p.stockStatus === 'known' || p.stockStatus === 'out_of_stock' ? Number(p.quantityOnHand) : null,
          stockStatus: p.stockStatus,
          costStatus: p.costStatus,
          barcode: p.barcode,
          aliases: p.aliases.map((a) => a.alias),
        })),
        count: matches.length,
        query: args.query,
      };
    }
    case 'get_product_details': {
      const { product } = await resolveProductRef(businessId, args);
      const full = await prisma.product.findUnique({
        where: { id: product.id },
        include: { category: true, brand: true, aliases: true },
      });
      return {
        productId: full!.id,
        name: full!.name,
        unit: full!.unit,
        category: full!.category?.name ?? null,
        brand: full!.brand?.name ?? null,
        sku: full!.sku,
        barcode: full!.barcode,
        purchasePrice: full!.costStatus === 'unknown' ? null : Number(full!.purchasePrice),
        costStatus: full!.costStatus,
        sellingPrice: Number(full!.sellingPrice),
        avgCost: full!.costStatus === 'unknown' ? null : Number(full!.weightedAvgCost),
        stock: full!.stockStatus === 'known' || full!.stockStatus === 'out_of_stock' ? Number(full!.quantityOnHand) : null,
        stockStatus: full!.stockStatus,
        minStockLevel: Number(full!.minStockLevel),
        aliases: full!.aliases.map((a) => a.alias),
        expiryDate: full!.expiryDate,
      };
    }
    case 'get_stock_balance': {
      if (args.productId || args.productName) {
        const { product } = await resolveProductRef(businessId, args);
        const p = await prisma.product.findUnique({ where: { id: product.id } });
        const stockKnown = p!.stockStatus === 'known' || p!.stockStatus === 'out_of_stock';
        const costKnown = p!.costStatus === 'confirmed' || p!.costStatus === 'estimated';
        return {
          productId: p!.id,
          name: p!.name,
          unit: p!.unit,
          quantityOnHand: stockKnown ? Number(p!.quantityOnHand) : null,
          stockStatus: p!.stockStatus,
          costStatus: p!.costStatus,
          costReliability: p!.costStatus,
          minStockLevel: Number(p!.minStockLevel),
          value: stockKnown && costKnown ? roundMoney(Number(p!.quantityOnHand) * Number(p!.weightedAvgCost)) : null,
          note: stockKnown
            ? costKnown
              ? null
              : 'Stock value is unavailable because the purchase cost is unknown or estimated.'
            : 'Stock quantity is unknown. It is not treated as zero.',
        };
      }
      const where: Record<string, unknown> = { businessId, deletedAt: null };
      if (args.categoryName) {
        where.category = { name: { contains: args.categoryName, mode: 'insensitive' } };
      }
      const products = await prisma.product.findMany({ where: where as never });
      const reliableValue = products.reduce((a, p) => {
        const stockKnown = p.stockStatus === 'known' || p.stockStatus === 'out_of_stock';
        const costKnown = p.costStatus === 'confirmed' || p.costStatus === 'estimated';
        return stockKnown && costKnown ? a + Number(p.quantityOnHand) * Number(p.weightedAvgCost) : a;
      }, 0);
      return {
        count: products.length,
        totalValue: roundMoney(reliableValue),
        incompleteStockProducts: products.filter((p) => p.stockStatus !== 'known' && p.stockStatus !== 'out_of_stock').length,
        unknownCostProducts: products.filter((p) => p.costStatus === 'unknown').length,
        products: products.map((p) => ({
          productId: p.id,
          name: p.name,
          unit: p.unit,
          quantityOnHand: p.stockStatus === 'known' || p.stockStatus === 'out_of_stock' ? Number(p.quantityOnHand) : null,
          stockStatus: p.stockStatus,
          costStatus: p.costStatus,
          minStockLevel: Number(p.minStockLevel),
        })),
      };
    }
    case 'get_sales_summary': {
      const range = resolvePeriod(args.period, args.from, args.to);
      const summary = await getSalesSummary(businessId, range);
      return { period: range, ...summary };
    }
    case 'get_profit_summary': {
      return getProfitSummary(businessId, args.period, args.from, args.to);
    }
    case 'get_trending_products': {
      const range = resolvePeriod(args.period, args.from, args.to);
      const list = await getTrendingProducts(businessId, range, args.direction ?? 'all', args.limit ?? 5);
      return { period: range, products: list };
    }
    case 'get_low_stock_products': {
      const list = await getLowStockProducts(businessId);
      return { count: list.length, products: list };
    }
    case 'get_expiring_products': {
      const list = await getExpiringProducts(businessId, args.days ?? 30);
      return { count: list.length, products: list };
    }
    case 'get_customer_debts': {
      let rows = await getCustomerDebts(businessId, { overdueOnly: args.overdueOnly });
      if (args.customerId) rows = rows.filter((r) => r.id === args.customerId);
      if (args.customerName) {
        const q = String(args.customerName).toLowerCase();
        rows = rows.filter((r) => r.name.toLowerCase().includes(q));
      }
      return {
        total: roundMoney(rows.reduce((a, r) => a + r.outstandingBalance, 0)),
        overdueTotal: roundMoney(rows.reduce((a, r) => a + r.overdueAmount, 0)),
        customers: rows,
      };
    }
    case 'get_customer_balance': {
      if (!args.customerId && !args.customerName) {
        throw new NeedsClarification({ needsClarification: true, message: 'Which customer?' });
      }
      const customer = await resolveCustomer(businessId, args);
      const debts = await getCustomerDebts(businessId, {});
      const match = debts.find((d) => d.id === customer!.id);
      return {
        customerId: customer!.id,
        name: customer!.name,
        outstandingBalance: match?.outstandingBalance ?? Number(customer!.outstandingBalance),
        creditLimit: Number(customer!.creditLimit),
        overdue: match?.overdue ?? false,
        overdueAmount: match?.overdueAmount ?? 0,
        daysOverdue: match?.daysOverdue ?? 0,
      };
    }
    case 'get_supplier_balances': {
      let rows = await getSupplierBalances(businessId);
      if (args.supplierId) rows = rows.filter((r) => r.id === args.supplierId);
      if (args.supplierName) {
        const q = String(args.supplierName).toLowerCase();
        rows = rows.filter((r) => r.name.toLowerCase().includes(q));
      }
      return { total: roundMoney(rows.reduce((a, r) => a + r.balance, 0)), suppliers: rows };
    }
    case 'list_invoices': {
      let customerId = args.customerId as string | undefined;
      if (!customerId && args.customerName) {
        const c = await resolveCustomer(businessId, { customerName: args.customerName });
        customerId = c?.id;
      }
      const invoices = await prisma.invoice.findMany({
        where: {
          businessId,
          customerId: customerId || undefined,
          status: args.status || undefined,
        },
        include: { customer: { select: { name: true } }, sale: { select: { number: true } } },
        orderBy: { issuedAt: 'desc' },
        take: args.limit ?? 20,
      });
      return {
        invoices: invoices.map((i) => ({
          invoiceId: i.id,
          number: i.number,
          saleId: i.saleId,
          customer: i.customer?.name ?? 'Walk-in',
          status: i.status,
          total: Number(i.total),
          amountPaid: Number(i.amountPaid),
          balanceDue: Number(i.balanceDue),
          issuedAt: i.issuedAt,
          dueDate: i.dueDate,
        })),
      };
    }
    case 'get_business_report': {
      return getPeriodReport(businessId, args.period, args.from, args.to, { includeSlowMoving: true });
    }
    case 'get_subscription_status': {
      const state = await getSubscriptionState(businessId);
      return {
        plan: state.plan?.name ?? null,
        state: state.access.state,
        isBlocked: state.access.isBlocked,
        daysRemainingInPeriod: state.access.daysRemainingInPeriod,
        graceDaysLeft: state.access.graceDaysLeft,
        currentPeriodEnd: state.subscription?.currentPeriodEnd ?? null,
        message: state.access.message,
      };
    }
    case 'get_product_cost_history': {
      const { product } = await resolveProductRef(businessId, args);
      return getProductPurchaseCostAnalytics(businessId, product.id);
    }
    case 'get_product_profit': {
      const { product } = await resolveProductRef(businessId, args);
      return getProductProfitAnalytics(businessId, product.id, {
        period: args.period,
        from: args.from,
        to: args.to,
      });
    }
    case 'get_incomplete_records': {
      return getIncompleteRecords(businessId);
    }
    case 'create_sale_draft': {
      const lines: Record<string, unknown>[] = [];
      const resolvedLines: {
        productId: string;
        productName: string;
        quantity: number;
        baseQuantity: number;
        unit: string;
        unitPrice: number;
        discount: number;
        lineTotal: number;
        availableStock: number | null;
        stockStatus: string;
        sufficientStock: boolean;
        cogs: number;
        costStatus: string;
        priceDiffers: boolean;
      }[] = [];
      let subtotal = 0;
      let estimatedCogs = 0;
      let costStatusOverall: 'confirmed' | 'estimated' | 'unknown' = 'confirmed';
      for (const item of args.items) {
        const { product } = await resolveProductRef(businessId, item);
        const enteredQty = item.quantity;
        const unit = item.unit ?? product.unit;
        const baseQty = await convertForProduct(businessId, product, enteredQty, unit);
        const registeredPrice = product.sellingPrice;
        const unitPrice = item.unitPrice ?? registeredPrice;
        const discount = item.discount ?? 0;
        const lineTotal = roundMoney(Math.max(0, enteredQty * unitPrice - discount));
        const costStatus = product.costStatus === 'unknown' ? 'unknown' : product.costStatus === 'estimated' ? 'estimated' : 'confirmed';
        if (costStatus === 'unknown') costStatusOverall = 'unknown';
        else if (costStatus === 'estimated' && costStatusOverall !== 'unknown') costStatusOverall = 'estimated';
        const cogs = costStatus === 'unknown' ? 0 : roundMoney(baseQty * product.weightedAvgCost);
        const stockKnown = product.stockStatus === 'known' || product.stockStatus === 'out_of_stock';
        const sufficient = stockKnown ? product.quantityOnHand >= baseQty : true;
        subtotal = roundMoney(subtotal + lineTotal);
        if (costStatus !== 'unknown') estimatedCogs = roundMoney(estimatedCogs + cogs);
        const priceDiffers = item.unitPrice !== undefined && Math.abs(unitPrice - registeredPrice) > 0.0001;
        resolvedLines.push({
          productId: product.id,
          productName: product.name,
          quantity: enteredQty,
          baseQuantity: baseQty,
          unit,
          unitPrice,
          discount,
          lineTotal,
          availableStock: stockKnown ? product.quantityOnHand : null,
          stockStatus: product.stockStatus,
          sufficientStock: sufficient,
          costStatus,
          cogs,
          priceDiffers,
        });
      }
      const discount = args.discount ?? 0;
      const total = roundMoney(Math.max(0, subtotal - discount));
      const paymentMethod = args.paymentMethod ?? 'CASH';
      const amountPaid = roundMoney(args.amountPaid ?? (paymentMethod === 'CREDIT' ? 0 : total));
      const customer = await resolveCustomer(businessId, { customerId: args.customerId, customerName: args.customerName });
      const estimatedGrossProfit = costStatusOverall === 'unknown' ? null : roundMoney(total - estimatedCogs);
      const warnings: string[] = [];
      for (const l of resolvedLines) {
        if (l.priceDiffers) warnings.push(`Price for ${l.productName} (${l.unitPrice}) differs from the registered price.`);
        if (l.availableStock !== null && !l.sufficientStock) warnings.push(`Only ${l.availableStock} ${l.unit} of ${l.productName} in stock.`);
        if (l.stockStatus !== 'known' && l.stockStatus !== 'out_of_stock') {
          warnings.push(`Stock quantity for ${l.productName} is unknown; remaining stock will not be calculated.`);
        }
        if (l.costStatus === 'unknown') {
          warnings.push(`Purchase cost for ${l.productName} is unknown. Revenue will be recorded, but confirmed profit cannot be calculated yet.`);
        } else if (l.costStatus === 'estimated') {
          warnings.push(`Purchase cost for ${l.productName} is only estimated; profit will be shown as estimated, not confirmed.`);
        }
      }
      const draftPayload = {
        customerId: customer?.id ?? null,
        customerName: customer?.name ?? null,
        lines: resolvedLines.map((l) => ({
          productId: l.productId,
          productName: l.productName,
          quantity: l.quantity,
          unit: l.unit,
          unitPrice: l.unitPrice,
          discount: l.discount,
          lineTotal: l.lineTotal,
          availableStock: l.availableStock,
          costStatus: l.costStatus,
          needsReview: l.priceDiffers || !l.sufficientStock || l.costStatus !== 'confirmed',
        })),
        subtotal,
        discount,
        total,
        estimatedCogs,
        estimatedGrossProfit,
        costStatus: costStatusOverall,
        profitCompleteness: costStatusOverall === 'confirmed' ? 'complete' : costStatusOverall === 'estimated' ? 'estimated' : 'incomplete',
        unknownCostRevenue: costStatusOverall === 'unknown' ? roundMoney(resolvedLines.filter((l) => l.costStatus === 'unknown').reduce((a, l) => a + l.lineTotal, 0)) : 0,
        paymentMethod,
        amountPaid,
        note: args.note,
      };
      const draft = await persistDraft(ctx, 'sale', draftPayload);
      return {
        draftId: draft.id,
        kind: 'sale',
        status: 'pending_confirmation',
        summary: {
          customerName: customer?.name ?? 'Walk-in customer',
          lines: resolvedLines.map((l) => ({
            productName: l.productName,
            quantity: l.quantity,
            unit: l.unit,
            unitPrice: l.unitPrice,
            lineTotal: l.lineTotal,
            costStatus: l.costStatus,
          })),
          subtotal,
          discount,
          total,
          estimatedCogs,
          estimatedGrossProfit,
          costStatus: costStatusOverall,
          profitCompleteness: costStatusOverall === 'confirmed' ? 'complete' : costStatusOverall === 'estimated' ? 'estimated' : 'incomplete',
          paymentMethod,
          amountPaid,
        },
        warnings,
        message:
          'Sale draft prepared. It has NOT been recorded. The user must press the confirmation button; only then will it be saved.' +
          (costStatusOverall === 'unknown'
            ? ' Note: purchase cost is unknown for some items, so confirmed profit is not yet determined.'
            : ''),
      };
    }
    case 'create_purchase_draft': {
      const resolvedLines: {
        productId: string;
        productName: string;
        quantity: number;
        baseQuantity: number;
        unit: string;
        unitCost: number;
        costStatus: string;
        discount: number;
        lineTotal: number;
        landedUnitCost: number;
      }[] = [];
      let itemsSubtotal = 0;
      for (const item of args.items) {
        const { product } = await resolveProductRef(businessId, item);
        const enteredQty = item.quantity;
        const unit = item.unit ?? product.unit;
        const baseQty = await convertForProduct(businessId, product, enteredQty, unit);
        const discount = item.discount ?? 0;
        const lineTotal = roundMoney(Math.max(0, enteredQty * item.unitCost - discount));
        const landedUnitCost = baseQty > 0 ? lineTotal / baseQty : 0;
        itemsSubtotal = roundMoney(itemsSubtotal + lineTotal);
        resolvedLines.push({
          productId: product.id,
          productName: product.name,
          quantity: enteredQty,
          baseQuantity: baseQty,
          unit,
          unitCost: item.unitCost,
          costStatus: item.costStatus ?? 'confirmed',
          discount,
          lineTotal,
          landedUnitCost,
        });
      }
      const extraCosts = args.extraCosts ?? 0;
      const total = roundMoney(itemsSubtotal + extraCosts);
      const paymentMethod = args.paymentMethod ?? 'CASH';
      const amountPaid = roundMoney(args.amountPaid ?? (paymentMethod === 'CREDIT' ? 0 : total));
      const supplier = await resolveSupplier(businessId, { supplierId: args.supplierId, supplierName: args.supplierName });
      const draftPayload = {
        supplierId: supplier?.id ?? null,
        supplierName: supplier?.name ?? null,
        lines: resolvedLines.map((l) => ({
          productId: l.productId,
          productName: l.productName,
          quantity: l.quantity,
          unit: l.unit,
          unitCost: l.unitCost,
          costStatus: l.costStatus,
          discount: l.discount,
          lineTotal: l.lineTotal,
        })),
        itemsSubtotal,
        extraCosts,
        total,
        purchaseDate: args.purchaseDate,
        paymentMethod,
        amountPaid,
        note: args.note,
      };
      const draft = await persistDraft(ctx, 'purchase', draftPayload);
      return {
        draftId: draft.id,
        kind: 'purchase',
        status: 'pending_confirmation',
        summary: {
          supplierName: supplier?.name ?? null,
          lines: resolvedLines.map((l) => ({
            productName: l.productName,
            quantity: l.quantity,
            unit: l.unit,
            unitCost: l.unitCost,
            costStatus: l.costStatus,
            lineTotal: l.lineTotal,
          })),
          itemsSubtotal,
          extraCosts,
          total,
          paymentMethod,
          amountPaid,
        },
        message:
          'Purchase draft prepared as a new cost batch (existing purchase costs are preserved). It has NOT been recorded until the user confirms.',
      };
    }
    case 'create_payment_draft': {
      let counterparty: { id: string; name: string; balance: number };
      if (args.counterpartyType === 'supplier') {
        const s = await resolveSupplier(businessId, { supplierId: args.counterpartyId, supplierName: args.counterpartyName });
        if (!s) throw new NeedsClarification({ needsClarification: true, message: 'Which supplier is this payment for?' });
        counterparty = { id: s.id, name: s.name, balance: Number(s.balance) };
      } else {
        const c = await resolveCustomer(businessId, { customerId: args.counterpartyId, customerName: args.counterpartyName });
        if (!c) throw new NeedsClarification({ needsClarification: true, message: 'Which customer is this payment from?' });
        counterparty = { id: c.id, name: c.name, balance: Number(c.outstandingBalance) };
      }
      const amount = roundMoney(args.amount);
      const newBalance = Math.max(0, roundMoney(counterparty.balance - amount));
      const draftPayload = {
        counterpartyType: args.counterpartyType,
        counterpartyId: counterparty.id,
        counterpartyName: counterparty.name,
        amount,
        method: args.method ?? 'CASH',
        previousBalance: counterparty.balance,
        newBalance,
        note: args.note,
      };
      const draft = await persistDraft(ctx, 'payment', draftPayload);
      return {
        draftId: draft.id,
        kind: 'payment',
        status: 'pending_confirmation',
        summary: { ...draftPayload },
        message: 'Payment draft prepared. It has NOT been recorded until the user confirms.',
      };
    }
    case 'create_expense_draft': {
      const draftPayload = {
        category: args.category ?? 'other',
        description: args.description,
        amount: roundMoney(args.amount),
        method: args.method ?? 'CASH',
        date: args.date ? new Date(args.date).toISOString() : new Date().toISOString(),
      };
      const draft = await persistDraft(ctx, 'expense', draftPayload);
      return {
        draftId: draft.id,
        kind: 'expense',
        status: 'pending_confirmation',
        summary: draftPayload,
        message: 'Expense draft prepared. It has NOT been recorded until the user confirms.',
      };
    }
    case 'create_product': {
      const productPayload = {
        name: args.name,
        unit: args.unit ?? 'pcs',
        ...(args.purchasePrice !== undefined ? { purchasePrice: args.purchasePrice } : {}),
        ...(args.costStatus ? { costStatus: args.costStatus } : {}),
        sellingPrice: args.sellingPrice ?? 0,
        minStockLevel: args.minStockLevel ?? 0,
        ...(args.quantityOnHand !== undefined ? { quantityOnHand: args.quantityOnHand } : {}),
        ...(args.stockStatus ? { stockStatus: args.stockStatus } : {}),
        ...(args.categoryName ? { categoryName: args.categoryName } : {}),
        sku: args.sku,
        barcode: args.barcode,
        aliases: args.aliases,
      };
      const draftPayload = { product: productPayload };
      const draft = await persistDraft(ctx, 'product_create', draftPayload);
      return {
        draftId: draft.id,
        kind: 'product_create',
        status: 'pending_confirmation',
        summary: productPayload,
        message:
          'New product draft prepared. It has NOT been saved until the user confirms.' +
          (args.costStatus === 'unknown' || (args.purchasePrice === undefined && !args.costStatus)
            ? ' Purchase cost is unknown; confirmed profit will not be fabricated.'
            : ''),
      };
    }
    case 'update_product_draft': {
      const { product } = await resolveProductRef(businessId, args);
      const full = await prisma.product.findUnique({ where: { id: product.id } });
      const changes: Record<string, unknown> = {};
      const fields = [
        'name',
        'unit',
        'sellingPrice',
        'purchasePrice',
        'costStatus',
        'minStockLevel',
        'categoryName',
        'brandName',
        'description',
        'sku',
        'barcode',
        'aliases',
      ] as const;
      for (const field of fields) {
        if (args[field] !== undefined) changes[field] = args[field];
      }
      if (Object.keys(changes).length === 0) {
        throw new NeedsClarification({
          needsClarification: true,
          reason: 'no_changes',
          message: 'What should I change on this product?',
        });
      }
      const draftPayload = {
        productId: product.id,
        productName: product.name,
        changes,
        reason: args.reason,
      };
      const draft = await persistDraft(ctx, 'product_update', draftPayload);
      return {
        draftId: draft.id,
        kind: 'product_update',
        status: 'pending_confirmation',
        summary: {
          productName: product.name,
          current: {
            name: full?.name,
            unit: full?.unit,
            sellingPrice: full ? Number(full.sellingPrice) : product.sellingPrice,
            purchasePrice: full?.costStatus === 'unknown' ? null : full ? Number(full.purchasePrice) : null,
            costStatus: full?.costStatus,
            minStockLevel: full ? Number(full.minStockLevel) : undefined,
          },
          changes,
        },
        message:
          'Product update draft prepared. Nothing has been changed yet. Ask the user to confirm before saving.',
      };
    }
    case 'create_stock_status_draft': {
      const { product } = await resolveProductRef(businessId, args);
      if (args.stockStatus === 'known' && args.quantity === undefined) {
        throw new NeedsClarification({
          needsClarification: true,
          reason: 'quantity_required',
          message: 'To confirm the stock count I need the actual quantity on hand.',
        });
      }
      const draftPayload = {
        productId: product.id,
        productName: product.name,
        stockStatus: args.stockStatus,
        quantity: args.quantity,
        reason: args.reason,
        note: args.note,
      };
      const draft = await persistDraft(ctx, 'stock_status', draftPayload);
      return {
        draftId: draft.id,
        kind: 'stock_status',
        status: 'pending_confirmation',
        summary: {
          productName: product.name,
          previousStockStatus: product.stockStatus,
          previousQuantity: product.stockStatus === 'known' || product.stockStatus === 'out_of_stock' ? product.quantityOnHand : null,
          newStockStatus: args.stockStatus,
          newQuantity: args.stockStatus === 'known' ? args.quantity : args.stockStatus === 'out_of_stock' ? 0 : null,
        },
        message:
          'Stock status draft prepared. It has NOT been saved. Ask the user to confirm before applying it.',
      };
    }
    case 'create_cost_correction_draft': {
      const { product } = await resolveProductRef(businessId, args);
      const unknownSales = await prisma.saleItem.count({
        where: { productId: product.id, costStatus: 'unknown', sale: { businessId, deletedAt: null } },
      });
      const draftPayload = {
        productId: product.id,
        productName: product.name,
        unitCost: args.unitCost,
        costStatus: args.costStatus ?? 'confirmed',
        purchaseItemId: args.purchaseItemId,
        effectiveDate: args.effectiveDate,
        note: args.note,
        recalculateSales: args.recalculateSales ?? false,
      };
      const draft = await persistDraft(ctx, 'cost_correction', draftPayload);
      return {
        draftId: draft.id,
        kind: 'cost_correction',
        status: 'pending_confirmation',
        summary: {
          productName: product.name,
          currentCost: product.costStatus === 'unknown' ? null : product.weightedAvgCost,
          newCost: args.unitCost,
          newCostStatus: args.costStatus ?? 'confirmed',
          affectedUnknownCostSaleLines: unknownSales,
          recalculateSales: args.recalculateSales ?? false,
        },
        message:
          'Cost correction draft prepared. Historical financial figures have NOT been changed yet. Ask the user to confirm.',
      };
    }
    case 'create_customer': {
      const customer = await prisma.customer.create({
        data: { businessId, name: args.name, phone: args.phone, email: args.email || null },
      });
      return { customerId: customer.id, name: customer.name, message: 'Customer created.' };
    }
    case 'create_supplier': {
      const supplier = await prisma.supplier.create({
        data: { businessId, name: args.name, phone: args.phone, email: args.email || null },
      });
      return { supplierId: supplier.id, name: supplier.name, message: 'Supplier created.' };
    }
    default:
      return { error: 'Tool not implemented' };
  }
}

export function toChatMessage(role: ChatMessage['role'], content: string): ChatMessage {
  return { role, content };
}
