import { randomUUID } from 'node:crypto';
import {
  canFulfil,
  convertQuantity,
  D,
  roundCost,
  roundMoney,
  weightedAverageCost,
  type UnitConversion,
} from '@benixms/shared';
import { prisma, type TxClient } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { notifyLowStockOnce } from './notification.service.js';

export interface OpContext {
  businessId: string;
  userId?: string | null;
  branchId?: string | null;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

async function nextNumber(tx: TxClient, businessId: string, key: string, prefix: string): Promise<string> {
  const counter = await tx.counter.upsert({
    where: { businessId_key: { businessId, key } },
    create: { businessId, key, value: 1 },
    update: { value: { increment: 1 } },
  });
  return `${prefix}-${String(counter.value).padStart(6, '0')}`;
}

function loadConversions(tx: TxClient, businessId: string, productId: string): Promise<UnitConversion[]> {
  return tx.unitConversion
    .findMany({ where: { businessId, OR: [{ productId }, { productId: null }] } })
    .then((rows) =>
      rows
        .sort((a, b) => (a.productId === productId ? 0 : 1) - (b.productId === productId ? 0 : 1))
        .map((r) => ({ fromUnit: r.fromUnit, toUnit: r.toUnit, factor: Number(r.factor) })),
    );
}

async function resolveBaseQty(
  tx: TxClient,
  businessId: string,
  product: { id: string; name: string; unit: string },
  qty: number,
  unit: string | undefined,
  conversions?: UnitConversion[],
): Promise<number> {
  if (!unit || unit.toLowerCase() === product.unit.toLowerCase()) return qty;
  const conv = conversions ?? (await loadConversions(tx, businessId, product.id));
  const result = convertQuantity(qty, unit, product.unit, conv);
  if (result === null) {
    throw new ApiError(
      400,
      'UNIT_CONVERSION_MISSING',
      `No unit conversion from "${unit}" to "${product.unit}" for ${product.name}`,
    );
  }
  return result;
}

// ─────────────────────────────────────────────────────────────────────────
// Purchases
// ─────────────────────────────────────────────────────────────────────────

export interface PurchaseItemInput {
  productId: string;
  quantity: number;
  unit?: string;
  unitCost: number;
  discount?: number;
  expiryDate?: string;
  batchNumber?: string;
}

export interface PurchaseInput {
  id?: string;
  clientId?: string;
  supplierId?: string | null;
  reference?: string;
  items: PurchaseItemInput[];
  extraCosts?: number;
  transportCost?: number;
  paymentMethod?: string;
  amountPaid?: number;
  note?: string;
  purchaseDate?: string;
  branchId?: string;
  createdAt?: string;
}

const purchaseInclude = { items: true, supplier: true } as const;

export async function applyPurchase(tx: TxClient, ctx: OpContext, input: PurchaseInput) {
  // Idempotency: never record the same purchase twice.
  const orClause: { id?: string; clientId?: string }[] = [];
  if (input.id) orClause.push({ id: input.id });
  if (input.clientId) orClause.push({ clientId: input.clientId });
  if (orClause.length > 0) {
    const existing = await tx.purchase.findFirst({
      where: { businessId: ctx.businessId, deletedAt: null, OR: orClause },
      include: purchaseInclude,
    });
    if (existing) return { purchase: existing, duplicate: true };
  }

  if (!input.items?.length) throw new ApiError(400, 'EMPTY_PURCHASE', 'A purchase needs at least one item');

  const business = await tx.business.findUniqueOrThrow({ where: { id: ctx.businessId } });
  const productIds = [...new Set(input.items.map((i) => i.productId))];
  const products = await tx.product.findMany({
    where: { businessId: ctx.businessId, id: { in: productIds }, deletedAt: null },
  });
  const productMap = new Map(products.map((p) => [p.id, p]));
  for (const item of input.items) {
    if (!productMap.has(item.productId)) {
      throw new ApiError(404, 'PRODUCT_NOT_FOUND', `Product ${item.productId} not found`);
    }
  }

  const totalExtra = roundMoney((input.extraCosts ?? 0) + (input.transportCost ?? 0));
  const conversions = new Map<string, UnitConversion[]>();
  const computed: {
    item: PurchaseItemInput;
    product: NonNullable<ReturnType<typeof productMap.get>>;
    enteredQty: number;
    baseQty: number;
    discount: number;
    lineValue: number;
    baseUnitCost: number;
  }[] = [];

  for (const item of input.items) {
    const product = productMap.get(item.productId)!;
    if (!conversions.has(product.id)) {
      conversions.set(product.id, await loadConversions(tx, ctx.businessId, product.id));
    }
    const enteredQty = Number(item.quantity);
    const baseQty = await resolveBaseQty(tx, ctx.businessId, product, enteredQty, item.unit, conversions.get(product.id));
    const discount = Number(item.discount ?? 0);
    const lineValue = roundMoney(D(enteredQty).times(D(item.unitCost)).minus(D(discount)));
    const baseUnitCost = baseQty > 0 ? roundCost(D(lineValue).div(D(baseQty))) : 0;
    computed.push({ item, product, enteredQty, baseQty, discount, lineValue, baseUnitCost });
  }

  const totalLineValue = computed.reduce((acc, l) => acc + l.lineValue, 0);
  const runtime = new Map<string, { qty: number; avg: number; lastPurchasePrice: number }>();
  for (const c of computed) {
    if (!runtime.has(c.product.id)) {
      runtime.set(c.product.id, {
        qty: Number(c.product.quantityOnHand),
        avg: Number(c.product.weightedAvgCost),
        lastPurchasePrice: Number(c.product.purchasePrice),
      });
    }
  }

  const subtotal = roundMoney(totalLineValue);
  const total = roundMoney(subtotal + totalExtra);
  const method = input.paymentMethod ?? 'CASH';
  const paid = roundMoney(clamp(input.amountPaid ?? (method === 'CREDIT' ? 0 : total), 0, total));
  const balanceDue = roundMoney(total - paid);
  if (balanceDue > 0 && !input.supplierId) {
    throw new ApiError(400, 'SUPPLIER_REQUIRED_FOR_CREDIT', 'A supplier is required for an unpaid purchase');
  }

  const id = input.id ?? input.clientId ?? randomUUID();
  const number = await nextNumber(tx, ctx.businessId, 'purchase', 'PUR');

  const itemData = computed.map((c) => {
    const state = runtime.get(c.product.id)!;
    const share = totalLineValue > 0 ? (totalExtra * c.lineValue) / totalLineValue : totalExtra / computed.length;
    const totalLineCost = roundMoney(c.lineValue + share);
    const landedUnitCost = c.baseQty > 0 ? roundCost(D(totalLineCost).div(D(c.baseQty))) : 0;
    const newAvg = weightedAverageCost(state.qty, state.avg, c.baseQty, landedUnitCost);
    state.qty = state.qty + c.baseQty;
    state.avg = newAvg;
    state.lastPurchasePrice = c.baseUnitCost;
    return {
      productId: c.product.id,
      productName: c.product.name,
      quantity: c.baseQty,
      enteredQuantity: c.enteredQty,
      unit: c.item.unit ?? c.product.unit,
      unitCost: c.baseUnitCost,
      landedUnitCost,
      discount: c.discount,
      lineTotal: c.lineValue,
      expiryDate: c.item.expiryDate ? new Date(c.item.expiryDate) : undefined,
      batchNumber: c.item.batchNumber,
      balanceAfter: state.qty,
    };
  });

  const purchase = await tx.purchase.create({
    data: {
      id,
      businessId: ctx.businessId,
      branchId: input.branchId ?? ctx.branchId ?? null,
      supplierId: input.supplierId ?? null,
      number,
      reference: input.reference,
      status: 'RECEIVED',
      paymentMethod: method,
      subtotal,
      extraCosts: totalExtra,
      transportCost: input.transportCost ?? 0,
      total,
      amountPaid: paid,
      balanceDue,
      note: input.note,
      purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : new Date(),
      clientId: input.clientId ?? null,
      createdByUserId: ctx.userId ?? null,
      createdAt: input.createdAt ? new Date(input.createdAt) : undefined,
      items: {
        create: itemData.map(({ balanceAfter: _b, ...rest }) => rest),
      },
    },
    include: purchaseInclude,
  });

  // Update stock + weighted-average cost, and record the stock movements.
  let mvIndex = 0;
  for (const d of itemData) {
    const state = runtime.get(d.productId)!;
    await tx.product.update({
      where: { id: d.productId },
      data: {
        quantityOnHand: state.qty,
        weightedAvgCost: state.avg,
        purchasePrice: d.unitCost,
      },
    });
    await tx.stockMovement.create({
      data: {
        businessId: ctx.businessId,
        productId: d.productId,
        branchId: purchase.branchId,
        type: 'PURCHASE',
        quantityDelta: d.quantity,
        balanceAfter: state.qty,
        unitCost: d.landedUnitCost,
        referenceType: 'PURCHASE',
        referenceId: purchase.id,
        clientId: input.clientId ? `${input.clientId}:mv:${mvIndex}` : null,
        createdByUserId: ctx.userId ?? null,
      },
    });
    mvIndex++;
  }

  if (input.supplierId && balanceDue > 0) {
    await tx.supplier.update({
      where: { id: input.supplierId },
      data: { balance: { increment: balanceDue } },
    });
  }
  if (paid > 0) {
    await tx.payment.create({
      data: {
        businessId: ctx.businessId,
        direction: 'OUT',
        supplierId: input.supplierId ?? null,
        purchaseId: purchase.id,
        amount: paid,
        method: method === 'CREDIT' ? 'CASH' : method,
        clientId: input.clientId ? `${input.clientId}:pay` : null,
        createdByUserId: ctx.userId ?? null,
      },
    });
  }

  return { purchase, duplicate: false };
}

// ─────────────────────────────────────────────────────────────────────────
// Sales
// ─────────────────────────────────────────────────────────────────────────

export interface SaleItemInput {
  productId: string;
  quantity: number;
  unit?: string;
  unitPrice?: number;
  discount?: number;
  batchNumber?: string;
}

export interface SaleInput {
  id?: string;
  clientId?: string;
  customerId?: string | null;
  branchId?: string;
  items: SaleItemInput[];
  discount?: number;
  paymentMethod?: string;
  amountPaid?: number;
  splits?: { method: string; amount: number }[];
  note?: string;
  dueDate?: string;
  createdAt?: string;
}

const saleInclude = { items: true, invoice: true, customer: true } as const;

export async function applySale(tx: TxClient, ctx: OpContext, input: SaleInput) {
  const orClause: { id?: string; clientId?: string }[] = [];
  if (input.id) orClause.push({ id: input.id });
  if (input.clientId) orClause.push({ clientId: input.clientId });
  if (orClause.length > 0) {
    const existing = await tx.sale.findFirst({
      where: { businessId: ctx.businessId, OR: orClause },
      include: saleInclude,
    });
    if (existing) return { sale: existing, duplicate: true };
  }

  if (!input.items?.length) throw new ApiError(400, 'EMPTY_SALE', 'A sale needs at least one item');

  const business = await tx.business.findUniqueOrThrow({ where: { id: ctx.businessId } });
  const allowNegative = business.allowNegativeStock;
  const productIds = [...new Set(input.items.map((i) => i.productId))];
  const products = await tx.product.findMany({
    where: { businessId: ctx.businessId, id: { in: productIds }, deletedAt: null },
  });
  const productMap = new Map(products.map((p) => [p.id, p]));
  for (const item of input.items) {
    if (!productMap.has(item.productId)) {
      throw new ApiError(404, 'PRODUCT_NOT_FOUND', `Product ${item.productId} not found`);
    }
  }

  const conversions = new Map<string, UnitConversion[]>();
  const runtime = new Map<string, number>();
  for (const p of products) runtime.set(p.id, Number(p.quantityOnHand));

  const itemData: {
    productId: string;
    productName: string;
    quantity: number;
    enteredQuantity: number;
    unit: string;
    unitPrice: number;
    discount: number;
    lineTotal: number;
    unitCost: number;
    cogs: number;
    batchNumber?: string;
  }[] = [];

  let subtotal = 0;
  let lineDiscounts = 0;
  let totalCogs = 0;

  for (const item of input.items) {
    const product = productMap.get(item.productId)!;
    if (!conversions.has(product.id)) {
      conversions.set(product.id, await loadConversions(tx, ctx.businessId, product.id));
    }
    const enteredQty = Number(item.quantity);
    const baseQty = await resolveBaseQty(tx, ctx.businessId, product, enteredQty, item.unit, conversions.get(product.id));
    const currentStock = runtime.get(product.id) ?? 0;
    if (!canFulfil(currentStock, baseQty, allowNegative)) {
      throw new ApiError(409, 'INSUFFICIENT_STOCK', `Insufficient stock for ${product.name}`, {
        productId: product.id,
        productName: product.name,
        available: currentStock,
        requested: baseQty,
      });
    }
    runtime.set(product.id, currentStock - baseQty);

    const unitPrice = item.unitPrice !== undefined ? Number(item.unitPrice) : Number(product.sellingPrice);
    const lineDiscount = Number(item.discount ?? 0);
    const lineTotal = roundMoney(Math.max(0, D(enteredQty).times(D(unitPrice)).minus(D(lineDiscount)).toNumber()));
    const unitCost = Number(product.weightedAvgCost);
    const lineCogs = roundMoney(D(baseQty).times(D(unitCost)));

    subtotal = roundMoney(subtotal + lineTotal);
    lineDiscounts = roundMoney(lineDiscounts + lineDiscount);
    totalCogs = roundMoney(totalCogs + lineCogs);

    itemData.push({
      productId: product.id,
      productName: product.name,
      quantity: baseQty,
      enteredQuantity: enteredQty,
      unit: item.unit ?? product.unit,
      unitPrice,
      discount: lineDiscount,
      lineTotal,
      unitCost,
      cogs: lineCogs,
      batchNumber: item.batchNumber,
    });
  }

  const extraDiscount = roundMoney(input.discount ?? 0);
  const total = roundMoney(Math.max(0, subtotal - extraDiscount));
  const grossProfit = roundMoney(total - totalCogs);
  const method = input.paymentMethod ?? 'CASH';

  let splits: { method: string; amount: number }[] = [];
  if (method === 'SPLIT' || (input.splits && input.splits.length > 0)) {
    splits = (input.splits ?? []).filter((s) => s.amount > 0).map((s) => ({ method: s.method, amount: roundMoney(s.amount) }));
  }
  let amountPaid: number;
  if (splits.length > 0) {
    amountPaid = roundMoney(clamp(splits.reduce((a, s) => a + s.amount, 0), 0, total));
  } else if (method === 'CREDIT') {
    amountPaid = roundMoney(clamp(input.amountPaid ?? 0, 0, total));
  } else {
    amountPaid = roundMoney(clamp(input.amountPaid ?? total, 0, total));
  }
  const balanceDue = roundMoney(Math.max(0, total - amountPaid));

  let customer = input.customerId
    ? await tx.customer.findFirst({ where: { id: input.customerId, businessId: ctx.businessId } })
    : null;
  if (input.customerId && !customer) throw new ApiError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
  if (balanceDue > 0 && !customer) {
    throw new ApiError(400, 'CUSTOMER_REQUIRED_FOR_CREDIT', 'A customer is required for a credit sale');
  }
  if (customer && balanceDue > 0 && Number(customer.creditLimit) > 0) {
    const projected = Number(customer.outstandingBalance) + balanceDue;
    if (projected > Number(customer.creditLimit)) {
      throw new ApiError(400, 'CREDIT_LIMIT_EXCEEDED', `${customer.name} exceeds their credit limit`, {
        creditLimit: Number(customer.creditLimit),
        projectedBalance: projected,
      });
    }
  }

  const id = input.id ?? input.clientId ?? randomUUID();
  const number = await nextNumber(tx, ctx.businessId, 'invoice', 'INV');
  const dueDate = input.dueDate
    ? new Date(input.dueDate)
    : customer
      ? new Date(Date.now() + customer.paymentDueDays * 24 * 60 * 60 * 1000)
      : undefined;

  const invoiceStatus = balanceDue <= 0 ? 'PAID' : amountPaid > 0 ? 'PARTIAL' : 'UNPAID';

  const sale = await tx.sale.create({
    data: {
      id,
      businessId: ctx.businessId,
      branchId: input.branchId ?? ctx.branchId ?? null,
      customerId: customer?.id ?? null,
      number,
      status: 'COMPLETED',
      paymentMethod: method,
      subtotal,
      discount: roundMoney(lineDiscounts + extraDiscount),
      total,
      amountPaid,
      balanceDue,
      cogs: totalCogs,
      grossProfit,
      note: input.note,
      dueDate,
      clientId: input.clientId ?? null,
      createdByUserId: ctx.userId ?? null,
      createdAt: input.createdAt ? new Date(input.createdAt) : undefined,
      items: { create: itemData },
      invoice: {
        create: {
          businessId: ctx.businessId,
          customerId: customer?.id ?? null,
          number,
          status: invoiceStatus,
          total,
          amountPaid,
          balanceDue,
          issuedAt: new Date(),
          dueDate,
        },
      },
    },
    include: saleInclude,
  });

  // Deduct stock and record movements.
  let mvIndex = 0;
  for (const d of itemData) {
    const newQty = runtime.get(d.productId)!;
    await tx.product.update({ where: { id: d.productId }, data: { quantityOnHand: newQty } });
    await tx.stockMovement.create({
      data: {
        businessId: ctx.businessId,
        productId: d.productId,
        branchId: sale.branchId,
        type: 'SALE',
        quantityDelta: -d.quantity,
        balanceAfter: newQty,
        unitCost: d.unitCost,
        referenceType: 'SALE',
        referenceId: sale.id,
        clientId: input.clientId ? `${input.clientId}:mv:${mvIndex}` : null,
        createdByUserId: ctx.userId ?? null,
      },
    });
    const soldProduct = productMap.get(d.productId);
    if (soldProduct && newQty <= Number(soldProduct.minStockLevel)) {
      try {
        await notifyLowStockOnce(tx, ctx.businessId, {
          id: soldProduct.id,
          name: soldProduct.name,
          quantityOnHand: newQty,
          unit: soldProduct.unit,
          minStockLevel: Number(soldProduct.minStockLevel),
        });
      } catch {
        // Notifications must never block a sale.
      }
    }
    mvIndex++;
  }

  if (customer && balanceDue > 0) {
    await tx.customer.update({
      where: { id: customer.id },
      data: { outstandingBalance: { increment: balanceDue } },
    });
  }

  if (amountPaid > 0) {
    const paySplits =
      splits.length > 0
        ? splits
        : [{ method: method === 'CREDIT' ? 'CASH' : method, amount: amountPaid }];
    let payIdx = 0;
    for (const sp of paySplits) {
      if (sp.amount <= 0) continue;
      await tx.payment.create({
        data: {
          businessId: ctx.businessId,
          direction: 'IN',
          customerId: customer?.id ?? null,
          saleId: sale.id,
          amount: sp.amount,
          method: sp.method,
          clientId: `${sale.id}:pay:${payIdx}`,
          createdByUserId: ctx.userId ?? null,
        },
      });
      payIdx++;
    }
  }

  return { sale, duplicate: false };
}

// ─────────────────────────────────────────────────────────────────────────
// Payments (customer receivables / supplier payables)
// ─────────────────────────────────────────────────────────────────────────

export async function applyCustomerPayment(
  tx: TxClient,
  ctx: OpContext,
  customerId: string,
  input: { amount: number; method?: string; note?: string; reference?: string; saleId?: string | null; clientId?: string },
) {
  if (input.clientId) {
    const existing = await tx.payment.findFirst({ where: { businessId: ctx.businessId, clientId: input.clientId } });
    if (existing) return { payment: existing, duplicate: true };
  }
  const customer = await tx.customer.findFirst({ where: { id: customerId, businessId: ctx.businessId } });
  if (!customer) throw new ApiError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new ApiError(400, 'INVALID_AMOUNT', 'Payment amount must be positive');

  const newBalance = Math.max(0, roundMoney(Number(customer.outstandingBalance) - amount));
  await tx.customer.update({ where: { id: customer.id }, data: { outstandingBalance: newBalance } });

  if (input.saleId) {
    const sale = await tx.sale.findFirst({ where: { id: input.saleId, businessId: ctx.businessId } });
    if (sale) {
      const newPaid = Math.min(Number(sale.total), roundMoney(Number(sale.amountPaid) + amount));
      const newDue = roundMoney(Number(sale.total) - newPaid);
      await tx.sale.update({
        where: { id: sale.id },
        data: { amountPaid: newPaid, balanceDue: newDue, status: newDue <= 0 ? 'COMPLETED' : sale.status },
      });
      const invoice = await tx.invoice.findUnique({ where: { saleId: sale.id } });
      if (invoice) {
        await tx.invoice.update({
          where: { id: invoice.id },
          data: {
            amountPaid: newPaid,
            balanceDue: newDue,
            status: newDue <= 0 ? 'PAID' : newPaid > 0 ? 'PARTIAL' : 'UNPAID',
          },
        });
      }
    }
  }

  const payment = await tx.payment.create({
    data: {
      businessId: ctx.businessId,
      direction: 'IN',
      customerId: customer.id,
      saleId: input.saleId ?? null,
      amount,
      method: input.method ?? 'CASH',
      reference: input.reference,
      note: input.note,
      clientId: input.clientId ?? null,
      createdByUserId: ctx.userId ?? null,
    },
  });
  return { payment, customer: { ...customer, outstandingBalance: newBalance }, duplicate: false };
}

export async function applySupplierPayment(
  tx: TxClient,
  ctx: OpContext,
  supplierId: string,
  input: { amount: number; method?: string; note?: string; reference?: string; purchaseId?: string | null; clientId?: string },
) {
  if (input.clientId) {
    const existing = await tx.payment.findFirst({ where: { businessId: ctx.businessId, clientId: input.clientId } });
    if (existing) return { payment: existing, duplicate: true };
  }
  const supplier = await tx.supplier.findFirst({ where: { id: supplierId, businessId: ctx.businessId } });
  if (!supplier) throw new ApiError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found');
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new ApiError(400, 'INVALID_AMOUNT', 'Payment amount must be positive');

  const newBalance = Math.max(0, roundMoney(Number(supplier.balance) - amount));
  await tx.supplier.update({ where: { id: supplier.id }, data: { balance: newBalance } });

  if (input.purchaseId) {
    const purchase = await tx.purchase.findFirst({ where: { id: input.purchaseId, businessId: ctx.businessId } });
    if (purchase) {
      const newPaid = Math.min(Number(purchase.total), roundMoney(Number(purchase.amountPaid) + amount));
      const newDue = roundMoney(Number(purchase.total) - newPaid);
      await tx.purchase.update({
        where: { id: purchase.id },
        data: { amountPaid: newPaid, balanceDue: newDue },
      });
    }
  }

  const payment = await tx.payment.create({
    data: {
      businessId: ctx.businessId,
      direction: 'OUT',
      supplierId: supplier.id,
      purchaseId: input.purchaseId ?? null,
      amount,
      method: input.method ?? 'CASH',
      reference: input.reference,
      note: input.note,
      clientId: input.clientId ?? null,
      createdByUserId: ctx.userId ?? null,
    },
  });
  return { payment, supplier: { ...supplier, balance: newBalance }, duplicate: false };
}

// ─────────────────────────────────────────────────────────────────────────
// Expenses
// ─────────────────────────────────────────────────────────────────────────

export interface ExpenseInput {
  clientId?: string;
  category?: string;
  description: string;
  amount: number;
  method?: string;
  date?: string;
  reference?: string;
  attachmentUrl?: string;
  employeeId?: string;
  branchId?: string;
}

export async function applyExpense(tx: TxClient, ctx: OpContext, input: ExpenseInput) {
  if (input.clientId) {
    const existing = await tx.expense.findFirst({ where: { businessId: ctx.businessId, clientId: input.clientId } });
    if (existing) return { expense: existing, duplicate: true };
  }
  if (input.amount <= 0) throw new ApiError(400, 'INVALID_AMOUNT', 'Expense amount must be positive');
  const expense = await tx.expense.create({
    data: {
      businessId: ctx.businessId,
      branchId: input.branchId ?? ctx.branchId ?? null,
      category: input.category ?? 'other',
      description: input.description,
      amount: roundMoney(input.amount),
      method: input.method ?? 'CASH',
      date: input.date ? new Date(input.date) : new Date(),
      reference: input.reference,
      attachmentUrl: input.attachmentUrl,
      employeeId: input.employeeId,
      clientId: input.clientId ?? null,
      createdByUserId: ctx.userId ?? null,
    },
  });
  return { expense, duplicate: false };
}

// ─────────────────────────────────────────────────────────────────────────
// Stock adjustments and transfers
// ─────────────────────────────────────────────────────────────────────────

export interface StockAdjustInput {
  clientId?: string;
  productId: string;
  quantityDelta: number;
  reason: string;
  note?: string;
  branchId?: string;
}

export async function applyStockAdjustment(tx: TxClient, ctx: OpContext, input: StockAdjustInput) {
  if (input.clientId) {
    const existing = await tx.stockMovement.findFirst({ where: { businessId: ctx.businessId, clientId: input.clientId } });
    if (existing) return { movement: existing, duplicate: true };
  }
  if (!input.quantityDelta || Number(input.quantityDelta) === 0) {
    throw new ApiError(400, 'INVALID_QUANTITY', 'Quantity delta must be non-zero');
  }
  const business = await tx.business.findUniqueOrThrow({ where: { id: ctx.businessId } });
  const product = await tx.product.findFirst({ where: { id: input.productId, businessId: ctx.businessId, deletedAt: null } });
  if (!product) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');

  const oldQty = Number(product.quantityOnHand);
  const newQty = roundMoney(oldQty + Number(input.quantityDelta));
  if (newQty < 0 && !business.allowNegativeStock) {
    throw new ApiError(409, 'INSUFFICIENT_STOCK', `Insufficient stock for ${product.name}`, {
      available: oldQty,
      requested: Math.abs(Number(input.quantityDelta)),
    });
  }
  await tx.product.update({ where: { id: product.id }, data: { quantityOnHand: newQty } });
  const movement = await tx.stockMovement.create({
    data: {
      businessId: ctx.businessId,
      productId: product.id,
      branchId: input.branchId ?? ctx.branchId ?? null,
      type: 'ADJUSTMENT',
      quantityDelta: Number(input.quantityDelta),
      balanceAfter: newQty,
      unitCost: Number(product.weightedAvgCost),
      reason: input.reason,
      note: input.note,
      clientId: input.clientId ?? null,
      createdByUserId: ctx.userId ?? null,
    },
  });
  return { movement, product: { ...product, quantityOnHand: newQty }, duplicate: false };
}

export interface StockTransferInput {
  clientId?: string;
  productId: string;
  fromBranchId: string;
  toBranchId: string;
  quantity: number;
  note?: string;
}

export async function applyStockTransfer(tx: TxClient, ctx: OpContext, input: StockTransferInput) {
  if (input.clientId) {
    const existing = await tx.stockTransfer.findFirst({ where: { businessId: ctx.businessId, clientId: input.clientId } });
    if (existing) return { transfer: existing, duplicate: true };
  }
  if (input.fromBranchId === input.toBranchId) {
    throw new ApiError(400, 'SAME_BRANCH', 'Source and destination branches must differ');
  }
  if (input.quantity <= 0) throw new ApiError(400, 'INVALID_QUANTITY', 'Quantity must be positive');
  const [from, to] = await Promise.all([
    tx.branch.findFirst({ where: { id: input.fromBranchId, businessId: ctx.businessId } }),
    tx.branch.findFirst({ where: { id: input.toBranchId, businessId: ctx.businessId } }),
  ]);
  if (!from || !to) throw new ApiError(404, 'BRANCH_NOT_FOUND', 'Branch not found');
  const product = await tx.product.findFirst({ where: { id: input.productId, businessId: ctx.businessId, deletedAt: null } });
  if (!product) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Product not found');

  const transfer = await tx.stockTransfer.create({
    data: {
      businessId: ctx.businessId,
      productId: product.id,
      fromBranchId: from.id,
      toBranchId: to.id,
      quantity: input.quantity,
      note: input.note,
      clientId: input.clientId ?? null,
      createdByUserId: ctx.userId ?? null,
    },
  });
  return { transfer, duplicate: false };
}

// ─────────────────────────────────────────────────────────────────────────
// Returns
// ─────────────────────────────────────────────────────────────────────────

export async function applySaleReturn(
  tx: TxClient,
  ctx: OpContext,
  saleId: string,
  input: { items: { productId: string; quantity: number }[]; reason?: string; refundMethod?: string; clientId?: string },
) {
  if (input.clientId) {
    const existing = await tx.saleReturn.findFirst({ where: { businessId: ctx.businessId, clientId: input.clientId } });
    if (existing) return { saleReturn: existing, duplicate: true };
  }
  const sale = await tx.sale.findFirst({
    where: { id: saleId, businessId: ctx.businessId },
    include: { items: true, invoice: true },
  });
  if (!sale) throw new ApiError(404, 'SALE_NOT_FOUND', 'Sale not found');

  const priorReturns = await tx.saleReturn.findMany({
    where: { saleId: sale.id },
    include: { items: true },
  });
  const returnedByProduct = new Map<string, number>();
  for (const r of priorReturns) {
    for (const it of r.items) {
      returnedByProduct.set(it.productId, (returnedByProduct.get(it.productId) ?? 0) + Number(it.quantity));
    }
  }
  const soldByProduct = new Map<string, { qty: number; value: number; cogs: number }>();
  for (const it of sale.items) {
    const prev = soldByProduct.get(it.productId) ?? { qty: 0, value: 0, cogs: 0 };
    soldByProduct.set(it.productId, {
      qty: prev.qty + Number(it.quantity),
      value: prev.value + Number(it.lineTotal),
      cogs: prev.cogs + Number(it.cogs),
    });
  }

  const returnItems: { productId: string; quantity: number; unitRefund: number; cogsReversed: number }[] = [];
  let totalRefund = 0;
  for (const item of input.items) {
    const sold = soldByProduct.get(item.productId);
    if (!sold) throw new ApiError(400, 'ITEM_NOT_IN_SALE', 'Returned product is not part of this sale');
    const already = returnedByProduct.get(item.productId) ?? 0;
    const maxReturnable = roundMoney(sold.qty - already);
    const qty = roundMoney(item.quantity);
    if (qty <= 0 || qty > maxReturnable) {
      throw new ApiError(400, 'INVALID_RETURN_QTY', `Cannot return ${qty}; only ${maxReturnable} returnable`);
    }
    const unitRefund = sold.qty > 0 ? sold.value / sold.qty : 0;
    const minUnitCost = sold.qty > 0 ? sold.cogs / sold.qty : 0;
    const refund = roundMoney(unitRefund * qty);
    const cogsReversed = roundMoney(minUnitCost * qty);
    totalRefund = roundMoney(totalRefund + refund);
    returnItems.push({ productId: item.productId, quantity: qty, unitRefund: roundMoney(unitRefund), cogsReversed });
  }

  const refundMethod = input.refundMethod ?? 'CASH';
  const saleReturn = await tx.saleReturn.create({
    data: {
      businessId: ctx.businessId,
      saleId: sale.id,
      reason: input.reason,
      totalRefund,
      method: refundMethod,
      clientId: input.clientId ?? null,
      createdByUserId: ctx.userId ?? null,
      items: { create: returnItems },
    },
    include: { items: true },
  });

  // Restock items and record movements.
  let mvIndex = 0;
  for (const it of returnItems) {
    const product = await tx.product.findUniqueOrThrow({ where: { id: it.productId } });
    const newQty = roundMoney(Number(product.quantityOnHand) + it.quantity);
    await tx.product.update({ where: { id: product.id }, data: { quantityOnHand: newQty } });
    await tx.stockMovement.create({
      data: {
        businessId: ctx.businessId,
        productId: product.id,
        branchId: sale.branchId,
        type: 'SALE_RETURN',
        quantityDelta: it.quantity,
        balanceAfter: newQty,
        unitCost: it.unitRefund,
        referenceType: 'SALE_RETURN',
        referenceId: saleReturn.id,
        clientId: input.clientId ? `${input.clientId}:mv:${mvIndex}` : null,
        createdByUserId: ctx.userId ?? null,
      },
    });
    mvIndex++;
  }

  // Reduce outstanding balance first; any remainder is a cash refund.
  let debtReduction = Math.min(totalRefund, Number(sale.balanceDue));
  if (debtReduction > 0) {
    const newSaleDue = roundMoney(Number(sale.balanceDue) - debtReduction);
    const newPaid = roundMoney(Number(sale.amountPaid));
    await tx.sale.update({ where: { id: sale.id }, data: { balanceDue: newSaleDue, status: newSaleDue <= 0 ? 'COMPLETED' : 'PARTIAL_RETURN' } });
    if (sale.invoice) {
      await tx.invoice.update({
        where: { id: sale.invoice.id },
        data: { balanceDue: newSaleDue, status: newSaleDue <= 0 ? 'PAID' : 'PARTIAL' },
      });
    }
    if (sale.customerId) {
      const customer = await tx.customer.findUnique({ where: { id: sale.customerId } });
      if (customer) {
        const newBal = Math.max(0, roundMoney(Number(customer.outstandingBalance) - debtReduction));
        await tx.customer.update({ where: { id: customer.id }, data: { outstandingBalance: newBal } });
      }
    }
  }
  const cashRefund = roundMoney(totalRefund - debtReduction);
  if (cashRefund > 0) {
    await tx.payment.create({
      data: {
        businessId: ctx.businessId,
        direction: 'OUT',
        customerId: sale.customerId,
        saleId: sale.id,
        amount: cashRefund,
        method: refundMethod,
        note: 'Sale return refund',
        clientId: input.clientId ? `${input.clientId}:refund` : null,
        createdByUserId: ctx.userId ?? null,
      },
    });
  }

  return { saleReturn, totalRefund, duplicate: false };
}

export async function applyPurchaseReturn(
  tx: TxClient,
  ctx: OpContext,
  purchaseId: string,
  input: { items: { productId: string; quantity: number }[]; reason?: string; clientId?: string },
) {
  if (input.clientId) {
    const existing = await tx.purchaseReturn.findFirst({ where: { businessId: ctx.businessId, clientId: input.clientId } });
    if (existing) return { purchaseReturn: existing, duplicate: true };
  }
  const business = await tx.business.findUniqueOrThrow({ where: { id: ctx.businessId } });
  const purchase = await tx.purchase.findFirst({
    where: { id: purchaseId, businessId: ctx.businessId },
    include: { items: true },
  });
  if (!purchase) throw new ApiError(404, 'PURCHASE_NOT_FOUND', 'Purchase not found');

  const prior = await tx.purchaseReturn.findMany({ where: { purchaseId: purchase.id }, include: { items: true } });
  const returnedByProduct = new Map<string, number>();
  for (const r of prior) {
    for (const it of r.items) {
      returnedByProduct.set(it.productId, (returnedByProduct.get(it.productId) ?? 0) + Number(it.quantity));
    }
  }
  const purchasedByProduct = new Map<string, { qty: number; value: number }>();
  for (const it of purchase.items) {
    const prev = purchasedByProduct.get(it.productId) ?? { qty: 0, value: 0 };
    purchasedByProduct.set(it.productId, { qty: prev.qty + Number(it.quantity), value: prev.value + Number(it.lineTotal) });
  }

  const returnItems: { productId: string; quantity: number; unitCost: number }[] = [];
  let total = 0;
  for (const item of input.items) {
    const bought = purchasedByProduct.get(item.productId);
    if (!bought) throw new ApiError(400, 'ITEM_NOT_IN_PURCHASE', 'Returned product is not part of this purchase');
    const already = returnedByProduct.get(item.productId) ?? 0;
    const maxReturnable = roundMoney(bought.qty - already);
    const qty = roundMoney(item.quantity);
    if (qty <= 0 || qty > maxReturnable) {
      throw new ApiError(400, 'INVALID_RETURN_QTY', `Cannot return ${qty}; only ${maxReturnable} returnable`);
    }
    const unitCost = bought.qty > 0 ? bought.value / bought.qty : 0;
    total = roundMoney(total + roundMoney(unitCost * qty));
    returnItems.push({ productId: item.productId, quantity: qty, unitCost: roundMoney(unitCost) });
  }

  const purchaseReturn = await tx.purchaseReturn.create({
    data: {
      businessId: ctx.businessId,
      purchaseId: purchase.id,
      reason: input.reason,
      total,
      clientId: input.clientId ?? null,
      createdByUserId: ctx.userId ?? null,
      items: { create: returnItems },
    },
    include: { items: true },
  });

  let mvIndex = 0;
  for (const it of returnItems) {
    const product = await tx.product.findUnique({ where: { id: it.productId } });
    if (product) {
      const oldQty = Number(product.quantityOnHand);
      const newQty = roundMoney(oldQty - it.quantity);
      if (newQty < 0 && !business.allowNegativeStock) {
        throw new ApiError(409, 'INSUFFICIENT_STOCK', `Insufficient stock to return ${product.name}`);
      }
      await tx.product.update({ where: { id: product.id }, data: { quantityOnHand: newQty } });
      await tx.stockMovement.create({
        data: {
          businessId: ctx.businessId,
          productId: product.id,
          branchId: purchase.branchId,
          type: 'PURCHASE_RETURN',
          quantityDelta: -it.quantity,
          balanceAfter: newQty,
          unitCost: it.unitCost,
          referenceType: 'PURCHASE_RETURN',
          referenceId: purchaseReturn.id,
          clientId: input.clientId ? `${input.clientId}:mv:${mvIndex}` : null,
          createdByUserId: ctx.userId ?? null,
        },
      });
      mvIndex++;
    }
  }

  if (purchase.supplierId && total > 0) {
    const supplier = await tx.supplier.findUnique({ where: { id: purchase.supplierId } });
    if (supplier) {
      const newBalance = Math.max(0, roundMoney(Number(supplier.balance) - total));
      await tx.supplier.update({ where: { id: supplier.id }, data: { balance: newBalance } });
    }
  }

  return { purchaseReturn, total, duplicate: false };
}

/** Convenience: run an operation inside a Serializable-safe interactive transaction. */
export function runInTransaction<T>(fn: (tx: TxClient) => Promise<T>): Promise<T> {
  return prisma.$transaction((tx) => fn(tx), { timeout: 20_000 });
}
