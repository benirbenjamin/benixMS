import { Router, type Request } from 'express';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import {
  createBranchSchema,
  createProductSchema,
  createPurchaseSchema,
  createSaleSchema,
  costCorrectionSchema,
  customerSchema,
  debtReminderSchema,
  expenseSchema,
  formatMoney,
  inviteEmployeeSchema,
  paymentSchema,
  saleReturnSchema,
  stockAdjustSchema,
  stockStatusSchema,
  stockTransferSchema,
  supplierSchema,
  updateBusinessSchema,
  updateMemberSchema,
  updateProductSchema,
  updateSaleSchema,
} from '@benixms/shared';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { queueEmail } from '../email/service.js';
import { writeAudit } from '../lib/audit.js';
import { ApiError } from '../lib/errors.js';
import { asyncHandler, created, ok } from '../lib/http.js';
import { toPlain } from '../lib/serialize.js';
import { requirePermission } from '../middleware/auth.js';
import {
  getIncompleteRecords,
  getProductProfitAnalytics,
  getProductPurchaseCostAnalytics,
} from '../services/analytics.service.js';
import * as businessService from '../services/business.service.js';
import { correctProductCost } from '../services/cost-correction.service.js';
import * as productService from '../services/product.service.js';
import {
  applyCustomerPayment,
  applyExpense,
  applyPurchase,
  applyPurchaseReturn,
  applySale,
  applySaleReturn,
  applySaleUpdate,
  applyStockAdjustment,
  applyStockTransfer,
  applySupplierPayment,
  runInTransaction,
} from '../services/inventory.service.js';
import {
  getCustomerDebts,
  getDashboard,
  getLowStockProducts,
  getPeriodReport,
  getSupplierBalances,
} from '../services/report.service.js';
import { generateInvoicePdf, generateReportPdf } from '../services/pdf.service.js';
import {
  assertWritable,
  completeSubscriptionPayment,
  findSubscriptionPayment,
  effectivePriceForMonths,
  getSubscriptionState,
} from '../services/subscription.service.js';
import {
  initiatePayment as initiateFlutterwavePayment,
  isFlutterwaveConfigured,
  verifyPaymentByReference,
} from '../services/flutterwave.service.js';
import { convertCurrency, SUPPORTED_PAYMENT_CURRENCIES } from '../services/exchange.service.js';
import {
  addUserReply,
  createSupportTicket,
  getTicketForUser,
  listTicketsForUser,
} from '../services/support.service.js';
import { getSyncStatus, pullSync, pushSync } from '../services/sync.service.js';
import { sendWhatsAppMessage } from '../services/whatsapp.service.js';
import aiRouter from './ai.routes.js';

const router = Router({ mergeParams: true });

const bId = (req: Request) => req.business!.id;

function reportQuery(req: Request) {
  return {
    period: typeof req.query.period === 'string' ? req.query.period : 'this_month',
    from: typeof req.query.from === 'string' ? req.query.from : undefined,
    to: typeof req.query.to === 'string' ? req.query.to : undefined,
  };
}

// ── Business profile ─────────────────────────────────────────────────────
router.get(
  '/',
  requirePermission('business.view'),
  asyncHandler(async (req, res) => ok(res, toPlain(req.business))),
);

router.patch(
  '/',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const input = updateBusinessSchema.parse(req.body);
    const updated = await businessService.updateBusiness(bId(req), input);
    return ok(res, toPlain(updated));
  }),
);

// ── Branches ─────────────────────────────────────────────────────────────
router.get(
  '/branches',
  requirePermission('business.view'),
  asyncHandler(async (req, res) => ok(res, toPlain(await businessService.listBranches(bId(req))))),
);

router.post(
  '/branches',
  requirePermission('branch.manage'),
  asyncHandler(async (req, res) => {
    const input = createBranchSchema.parse(req.body);
    return created(res, toPlain(await businessService.createBranch(bId(req), input)));
  }),
);

// ── Members / employees & devices ────────────────────────────────────────
router.get(
  '/members',
  requirePermission('business.view'),
  asyncHandler(async (req, res) => ok(res, await businessService.listMembers(bId(req)))),
);

router.post(
  '/members',
  requirePermission('employee.invite'),
  asyncHandler(async (req, res) => {
    const input = inviteEmployeeSchema.parse(req.body);
    const member = await businessService.inviteMember(bId(req), input, req.business!.name, req.business!.language);
    return created(res, member);
  }),
);

router.patch(
  '/members/:memberId',
  requirePermission('employee.manage'),
  asyncHandler(async (req, res) => {
    const input = updateMemberSchema.parse(req.body);
    return ok(res, toPlain(await businessService.updateMember(bId(req), req.params.memberId, input)));
  }),
);

router.get(
  '/devices',
  requirePermission('device.manage'),
  asyncHandler(async (req, res) => ok(res, toPlain(await businessService.listDevices(bId(req))))),
);

// ── Categories ───────────────────────────────────────────────────────────
router.get(
  '/categories',
  requirePermission('product.view'),
  asyncHandler(async (req, res) => ok(res, toPlain(await productService.listCategories(bId(req))))),
);

router.post(
  '/categories',
  requirePermission('product.create'),
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name) throw new ApiError(400, 'INVALID_NAME', 'Category name is required');
    return created(res, toPlain(await productService.createCategory(bId(req), name)));
  }),
);

// ── Products ─────────────────────────────────────────────────────────────
router.get(
  '/products',
  requirePermission('product.view'),
  asyncHandler(async (req, res) => {
    const q = req.query;
    const products = await productService.listProducts(bId(req), {
      search: typeof q.search === 'string' ? q.search : undefined,
      categoryId: typeof q.categoryId === 'string' ? q.categoryId : undefined,
      barcode: typeof q.barcode === 'string' ? q.barcode : undefined,
      lowStock: q.lowStock === 'true',
      take: q.take ? Number(q.take) : undefined,
      skip: q.skip ? Number(q.skip) : undefined,
    });
    return ok(res, toPlain(products));
  }),
);

router.post(
  '/products',
  requirePermission('product.create'),
  asyncHandler(async (req, res) => {
    const input = createProductSchema.parse(req.body);
    return created(res, toPlain(await productService.createProduct(bId(req), input)));
  }),
);

router.get(
  '/products/:productId',
  requirePermission('product.view'),
  asyncHandler(async (req, res) => ok(res, toPlain(await productService.getProduct(bId(req), req.params.productId)))),
);

router.patch(
  '/products/:productId',
  requirePermission('product.update'),
  asyncHandler(async (req, res) => {
    const input = updateProductSchema.parse(req.body);
    return ok(res, toPlain(await productService.updateProduct(bId(req), req.params.productId, input)));
  }),
);

router.delete(
  '/products/:productId',
  requirePermission('product.delete'),
  asyncHandler(async (req, res) => ok(res, await productService.deleteProduct(bId(req), req.params.productId))),
);

router.patch(
  '/products/:productId/stock-status',
  requirePermission('product.update'),
  asyncHandler(async (req, res) => {
    const input = stockStatusSchema.parse(req.body);
    const updated = await productService.updateProductStockStatus(bId(req), req.params.productId, input, req.user!.id);
    await writeAudit({
      req,
      businessId: bId(req),
      action: 'product.stock_status',
      entityType: 'Product',
      entityId: req.params.productId,
      metadata: { ...input, previousStatus: updated.previousStatus, previousQuantity: updated.previousQuantity },
    });
    return ok(res, toPlain(updated));
  }),
);

router.post(
  '/products/:productId/cost-corrections',
  requirePermission('product.update'),
  asyncHandler(async (req, res) => {
    const input = costCorrectionSchema.parse(req.body);
    const result = await correctProductCost(bId(req), req.params.productId, input, req.user!.id);
    return ok(res, toPlain(result));
  }),
);

router.get(
  '/products/:productId/purchase-costs',
  requirePermission('product.view'),
  asyncHandler(async (req, res) => ok(res, await getProductPurchaseCostAnalytics(bId(req), req.params.productId))),
);

router.get(
  '/products/:productId/profit-analytics',
  requirePermission('report.view'),
  asyncHandler(async (req, res) => {
    const period = typeof req.query.period === 'string' ? req.query.period : 'this_month';
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    return ok(res, await getProductProfitAnalytics(bId(req), req.params.productId, { period, from, to }));
  }),
);

router.get(
  '/analytics/incomplete-records',
  requirePermission('report.view'),
  asyncHandler(async (req, res) => ok(res, await getIncompleteRecords(bId(req)))),
);

// ── Stock adjustments / transfers / movements ────────────────────────────
router.post(
  '/stock/adjust',
  requirePermission('stock.adjust'),
  asyncHandler(async (req, res) => {
    const input = stockAdjustSchema.parse(req.body);
    await assertWritable(bId(req));
    const result = await runInTransaction((tx) =>
      applyStockAdjustment(tx, { businessId: bId(req), userId: req.user!.id }, input),
    );
    return created(res, toPlain(result));
  }),
);

router.post(
  '/stock/transfer',
  requirePermission('stock.transfer'),
  asyncHandler(async (req, res) => {
    const input = stockTransferSchema.parse(req.body);
    const result = await runInTransaction((tx) =>
      applyStockTransfer(tx, { businessId: bId(req), userId: req.user!.id }, input),
    );
    return created(res, toPlain(result));
  }),
);

router.get(
  '/stock/movements',
  requirePermission('stock.view'),
  asyncHandler(async (req, res) => {
    const productId = typeof req.query.productId === 'string' ? req.query.productId : undefined;
    const movements = await prisma.stockMovement.findMany({
      where: { businessId: bId(req), productId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return ok(res, toPlain(movements));
  }),
);

// ── Sales ────────────────────────────────────────────────────────────────
router.get(
  '/sales',
  requirePermission('sale.view'),
  asyncHandler(async (req, res) => {
    const take = req.query.take ? Math.min(Number(req.query.take), 200) : 50;
    const sales = await prisma.sale.findMany({
      where: { businessId: bId(req), deletedAt: null },
      include: { items: true, invoice: true, customer: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take,
    });
    return ok(res, toPlain(sales));
  }),
);

router.post(
  '/sales',
  requirePermission('sale.create'),
  asyncHandler(async (req, res) => {
    const input = createSaleSchema.parse(req.body);
    await assertWritable(bId(req));
    const result = await runInTransaction((tx) =>
      applySale(tx, { businessId: bId(req), userId: req.user!.id, branchId: input.branchId ?? null }, input),
    );
    const sale = await prisma.sale.findUnique({
      where: { id: result.sale.id },
      include: { items: true, invoice: true, customer: true },
    });
    return created(res, toPlain(sale));
  }),
);

router.get(
  '/sales/:saleId',
  requirePermission('sale.view'),
  asyncHandler(async (req, res) => {
    const sale = await prisma.sale.findFirst({
      where: { id: req.params.saleId, businessId: bId(req) },
      include: { items: true, invoice: true, customer: true, payments: true },
    });
    if (!sale) throw new ApiError(404, 'SALE_NOT_FOUND', 'Sale not found');
    return ok(res, toPlain(sale));
  }),
);

router.patch(
  '/sales/:saleId',
  requirePermission('sale.create'),
  asyncHandler(async (req, res) => {
    const input = updateSaleSchema.parse(req.body);
    await assertWritable(bId(req));
    const result = await runInTransaction((tx) =>
      applySaleUpdate(tx, { businessId: bId(req), userId: req.user!.id }, req.params.saleId, input),
    );
    return ok(res, toPlain(result.sale));
  }),
);

router.post(
  '/sales/:saleId/return',
  requirePermission('sale.return'),
  asyncHandler(async (req, res) => {
    const input = saleReturnSchema.parse(req.body);
    const result = await runInTransaction((tx) =>
      applySaleReturn(tx, { businessId: bId(req), userId: req.user!.id }, req.params.saleId, input),
    );
    return created(res, toPlain(result));
  }),
);

router.get(
  '/sales/:saleId/invoice.pdf',
  requirePermission('sale.view'),
  asyncHandler(async (req, res) => {
    const sale = await prisma.sale.findFirst({
      where: { id: req.params.saleId, businessId: bId(req) },
      include: { items: true, customer: true },
    });
    if (!sale) throw new ApiError(404, 'SALE_NOT_FOUND', 'Sale not found');
    const business = req.business!;
    const pdf = await generateInvoicePdf({
      business: { name: business.name, phone: business.phone, email: business.email, address: business.address },
      sale: {
        number: sale.number,
        createdAt: sale.createdAt,
        items: sale.items.map((i) => ({
          productName: i.productName,
          quantity: Number(i.enteredQuantity ?? i.quantity),
          unit: i.unit,
          unitPrice: Number(i.unitPrice),
          lineTotal: Number(i.lineTotal),
        })),
        subtotal: Number(sale.subtotal),
        discount: Number(sale.discount),
        total: Number(sale.total),
        amountPaid: Number(sale.amountPaid),
        balanceDue: Number(sale.balanceDue),
        status: sale.balanceDue.lte(0) ? 'PAID' : sale.amountPaid.gt(0) ? 'PARTIAL' : 'UNPAID',
      },
      customer: sale.customer
        ? {
            name: sale.customer.name,
            email: sale.customer.email,
            phone: sale.customer.phone,
            address: sale.customer.address,
          }
        : null,
      currency: business.currency,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="invoice-${sale.number}.pdf"`);
    return res.send(pdf);
  }),
);

router.post(
  '/sales/:saleId/invoice/email',
  requirePermission('invoice.send'),
  asyncHandler(async (req, res) => {
    const sale = await prisma.sale.findFirst({
      where: { id: req.params.saleId, businessId: bId(req) },
      include: { items: true, customer: true },
    });
    if (!sale) throw new ApiError(404, 'SALE_NOT_FOUND', 'Sale not found');
    const to =
      (typeof req.body?.email === 'string' && req.body.email) || sale.customer?.email || '';
    if (!to) throw new ApiError(400, 'EMAIL_REQUIRED', 'No customer email address is available');
    const business = req.business!;
    const pdf = await generateInvoicePdf({
      business: { name: business.name, phone: business.phone, email: business.email, address: business.address },
      sale: {
        number: sale.number,
        createdAt: sale.createdAt,
        items: sale.items.map((i) => ({
          productName: i.productName,
          quantity: Number(i.enteredQuantity ?? i.quantity),
          unit: i.unit,
          unitPrice: Number(i.unitPrice),
          lineTotal: Number(i.lineTotal),
        })),
        subtotal: Number(sale.subtotal),
        discount: Number(sale.discount),
        total: Number(sale.total),
        amountPaid: Number(sale.amountPaid),
        balanceDue: Number(sale.balanceDue),
        status: sale.balanceDue.lte(0) ? 'PAID' : sale.amountPaid.gt(0) ? 'PARTIAL' : 'UNPAID',
      },
      customer: sale.customer
        ? { name: sale.customer.name, email: sale.customer.email, phone: sale.customer.phone, address: sale.customer.address }
        : null,
      currency: business.currency,
    });
    const log = await queueEmail({
      businessId: bId(req),
      to,
      template: 'invoice',
      language: business.language,
      vars: {
        businessName: business.name,
        invoiceNumber: sale.number,
        customerName: sale.customer?.name ?? 'Customer',
        total: formatMoney(Number(sale.total), business.currency),
        amountPaid: formatMoney(Number(sale.amountPaid), business.currency),
        balanceDue: formatMoney(Number(sale.balanceDue), business.currency),
        dueDate: sale.dueDate ? sale.dueDate.toLocaleDateString('en-GB') : '—',
      },
      attachments: [{ filename: `invoice-${sale.number}.pdf`, contentBase64: pdf.toString('base64') }],
      relatedType: 'sale',
      relatedId: sale.id,
    });
    const whatsapp = sale.customer?.phone
      ? await sendWhatsAppMessage({
          to: sale.customer.phone,
          businessId: bId(req),
          relatedType: 'sale',
          relatedId: sale.id,
          message:
            `${business.name} — Invoice ${sale.number}\n` +
            `Total: ${formatMoney(Number(sale.total), business.currency)}\n` +
            `Paid: ${formatMoney(Number(sale.amountPaid), business.currency)}\n` +
            `Balance due: ${formatMoney(Number(sale.balanceDue), business.currency)}\n` +
            `Thank you for your business.`,
        })
      : { sent: false, status: 'SKIPPED', skipped: 'Customer has no phone number' };
    return ok(res, { queued: true, emailLogId: log?.id, status: log?.status, whatsapp });
  }),
);

router.post(
  '/sales/:saleId/invoice/whatsapp',
  requirePermission('invoice.send'),
  asyncHandler(async (req, res) => {
    const sale = await prisma.sale.findFirst({
      where: { id: req.params.saleId, businessId: bId(req) },
      include: { items: true, customer: true },
    });
    if (!sale) throw new ApiError(404, 'SALE_NOT_FOUND', 'Sale not found');
    const phone =
      (typeof req.body?.phone === 'string' && req.body.phone) || sale.customer?.phone || '';
    if (!phone) throw new ApiError(400, 'PHONE_REQUIRED', 'No customer phone number is available');
    const business = req.business!;
    const customMessage = typeof req.body?.message === 'string' && req.body.message.trim() ? req.body.message.trim() : null;
    const message =
      customMessage ??
      `${business.name} — Invoice ${sale.number}\n` +
        `Items: ${sale.items.map((i) => `${Number(i.enteredQuantity ?? i.quantity)} ${i.unit} ${i.productName}`).join(', ')}\n` +
        `Total: ${formatMoney(Number(sale.total), business.currency)}\n` +
        `Paid: ${formatMoney(Number(sale.amountPaid), business.currency)}\n` +
        `Balance due: ${formatMoney(Number(sale.balanceDue), business.currency)}\n` +
        `Thank you for your business.`;
    const result = await sendWhatsAppMessage({
      to: phone,
      message,
      businessId: bId(req),
      relatedType: 'sale',
      relatedId: sale.id,
    });
    if (!result.sent && result.skipped && result.skipped !== 'WhatsApp is not configured') {
      throw new ApiError(400, 'WHATSAPP_ERROR', result.skipped);
    }
    return ok(res, result);
  }),
);

// ── Purchases ────────────────────────────────────────────────────────────
router.get(
  '/purchases',
  requirePermission('purchase.view'),
  asyncHandler(async (req, res) => {
    const purchases = await prisma.purchase.findMany({
      where: { businessId: bId(req), deletedAt: null },
      include: { items: true, supplier: { select: { id: true, name: true } } },
      orderBy: { purchaseDate: 'desc' },
      take: 100,
    });
    return ok(res, toPlain(purchases));
  }),
);

router.post(
  '/purchases',
  requirePermission('purchase.create'),
  asyncHandler(async (req, res) => {
    const input = createPurchaseSchema.parse(req.body);
    await assertWritable(bId(req));
    const result = await runInTransaction((tx) =>
      applyPurchase(tx, { businessId: bId(req), userId: req.user!.id, branchId: input.branchId ?? null }, input),
    );
    const purchase = await prisma.purchase.findUnique({
      where: { id: result.purchase.id },
      include: { items: true, supplier: true },
    });
    return created(res, toPlain(purchase));
  }),
);

router.get(
  '/purchases/:purchaseId',
  requirePermission('purchase.view'),
  asyncHandler(async (req, res) => {
    const purchase = await prisma.purchase.findFirst({
      where: { id: req.params.purchaseId, businessId: bId(req) },
      include: { items: true, supplier: true },
    });
    if (!purchase) throw new ApiError(404, 'PURCHASE_NOT_FOUND', 'Purchase not found');
    return ok(res, toPlain(purchase));
  }),
);

router.post(
  '/purchases/:purchaseId/return',
  requirePermission('purchase.return'),
  asyncHandler(async (req, res) => {
    const items = Array.isArray(req.body?.items)
      ? (req.body.items as { productId: string; quantity: number }[])
      : [];
    if (items.length === 0) throw new ApiError(400, 'EMPTY_RETURN', 'Return items are required');
    const result = await runInTransaction((tx) =>
      applyPurchaseReturn(tx, { businessId: bId(req), userId: req.user!.id }, req.params.purchaseId, {
        items,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
      }),
    );
    return created(res, toPlain(result));
  }),
);

// ── Customers & debts ────────────────────────────────────────────────────
router.get(
  '/customers',
  requirePermission('customer.view'),
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const customers = await prisma.customer.findMany({
      where: {
        businessId: bId(req),
        ...(search ? { name: { contains: search, mode: 'insensitive' as const } } : {}),
      },
      orderBy: { name: 'asc' },
      take: 200,
    });
    return ok(res, toPlain(customers));
  }),
);

router.post(
  '/customers',
  requirePermission('customer.create'),
  asyncHandler(async (req, res) => {
    const input = customerSchema.parse(req.body);
    const customer = await prisma.customer.create({
      data: {
        businessId: bId(req),
        name: input.name,
        phone: input.phone,
        email: input.email || null,
        address: input.address,
        reference: input.reference,
        creditLimit: input.creditLimit,
        paymentDueDays: input.paymentDueDays,
        notes: input.notes,
      },
    });
    return created(res, toPlain(customer));
  }),
);

router.patch(
  '/customers/:customerId',
  requirePermission('customer.update'),
  asyncHandler(async (req, res) => {
    const existing = await prisma.customer.findFirst({
      where: { id: req.params.customerId, businessId: bId(req) },
    });
    if (!existing) throw new ApiError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
    const input = customerSchema.partial().parse(req.body);
    const customer = await prisma.customer.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        phone: input.phone,
        email: input.email === '' ? null : input.email,
        address: input.address,
        reference: input.reference,
        creditLimit: input.creditLimit,
        paymentDueDays: input.paymentDueDays,
        notes: input.notes,
      },
    });
    return ok(res, toPlain(customer));
  }),
);

router.post(
  '/customers/:customerId/payments',
  requirePermission('customer.payment'),
  asyncHandler(async (req, res) => {
    const input = paymentSchema.parse(req.body);
    await assertWritable(bId(req));
    const result = await runInTransaction((tx) =>
      applyCustomerPayment(tx, { businessId: bId(req), userId: req.user!.id }, req.params.customerId, input),
    );
    return created(res, toPlain(result));
  }),
);

router.get(
  '/debts',
  requirePermission('customer.view'),
  asyncHandler(async (req, res) => {
    const [customers, suppliers] = await Promise.all([
      getCustomerDebts(bId(req), { overdueOnly: req.query.overdueOnly === 'true' }),
      getSupplierBalances(bId(req)),
    ]);
    return ok(res, { customerDebts: customers, supplierBalances: suppliers });
  }),
);

router.post(
  '/debts/remind',
  requirePermission('customer.view'),
  asyncHandler(async (req, res) => {
    const input = debtReminderSchema.parse(req.body);
    const customer = await prisma.customer.findFirst({
      where: { id: input.customerId, businessId: bId(req) },
    });
    if (!customer) throw new ApiError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
    if (!customer.email) throw new ApiError(400, 'EMAIL_REQUIRED', 'Customer has no email address');
    const day = new Date().toISOString().slice(0, 10);
    const business = req.business!;
    const log = await queueEmail({
      businessId: bId(req),
      to: customer.email,
      template: 'debt_reminder',
      language: business.language,
      vars: {
        businessName: business.name,
        customerName: customer.name,
        balance: formatMoney(Number(customer.outstandingBalance), business.currency),
      },
      dedupeKey: `debt-reminder:${customer.id}:${day}`,
      relatedType: 'customer',
      relatedId: customer.id,
    });
    return ok(res, { queued: true, emailLogId: log?.id, status: log?.status });
  }),
);

// ── Suppliers ────────────────────────────────────────────────────────────
router.get(
  '/suppliers',
  requirePermission('supplier.view'),
  asyncHandler(async (req, res) => {
    const suppliers = await prisma.supplier.findMany({
      where: { businessId: bId(req) },
      orderBy: { name: 'asc' },
      take: 200,
    });
    return ok(res, toPlain(suppliers));
  }),
);

router.post(
  '/suppliers',
  requirePermission('supplier.create'),
  asyncHandler(async (req, res) => {
    const input = supplierSchema.parse(req.body);
    const supplier = await prisma.supplier.create({
      data: {
        businessId: bId(req),
        name: input.name,
        phone: input.phone,
        email: input.email || null,
        address: input.address,
        reference: input.reference,
        notes: input.notes,
      },
    });
    return created(res, toPlain(supplier));
  }),
);

router.post(
  '/suppliers/:supplierId/payments',
  requirePermission('supplier.payment'),
  asyncHandler(async (req, res) => {
    const input = paymentSchema.parse(req.body);
    await assertWritable(bId(req));
    const result = await runInTransaction((tx) =>
      applySupplierPayment(tx, { businessId: bId(req), userId: req.user!.id }, req.params.supplierId, input),
    );
    return created(res, toPlain(result));
  }),
);

// ── Expenses ─────────────────────────────────────────────────────────────
router.get(
  '/expenses',
  requirePermission('expense.view'),
  asyncHandler(async (req, res) => {
    const expenses = await prisma.expense.findMany({
      where: { businessId: bId(req) },
      orderBy: { date: 'desc' },
      take: 200,
    });
    return ok(res, toPlain(expenses));
  }),
);

router.post(
  '/expenses',
  requirePermission('expense.create'),
  asyncHandler(async (req, res) => {
    const input = expenseSchema.parse(req.body);
    await assertWritable(bId(req));
    const result = await runInTransaction((tx) =>
      applyExpense(tx, { businessId: bId(req), userId: req.user!.id }, input),
    );
    return created(res, toPlain(result.expense));
  }),
);

// ── Reports ──────────────────────────────────────────────────────────────
router.get(
  '/reports/dashboard',
  requirePermission('report.view'),
  asyncHandler(async (req, res) => ok(res, await getDashboard(bId(req)))),
);

router.get(
  '/reports/summary',
  requirePermission('report.view'),
  asyncHandler(async (req, res) => {
    const q = reportQuery(req);
    const report = await getPeriodReport(bId(req), q.period, q.from, q.to, { includeSlowMoving: true });
    return ok(res, report);
  }),
);

router.get(
  '/reports/summary.pdf',
  requirePermission('report.view'),
  asyncHandler(async (req, res) => {
    const q = reportQuery(req);
    const report = await getPeriodReport(bId(req), q.period, q.from, q.to, { includeSlowMoving: true });
    const pdf = await generateReportPdf(report, req.business!, req.business!.currency);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="report-${q.period}.pdf"`);
    return res.send(pdf);
  }),
);

router.get(
  '/reports/summary.xlsx',
  requirePermission('report.view'),
  asyncHandler(async (req, res) => {
    const q = reportQuery(req);
    const report = await getPeriodReport(bId(req), q.period, q.from, q.to, { includeSlowMoving: true });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Report');
    ws.columns = [
      { header: 'Metric', key: 'metric', width: 34 },
      { header: 'Value', key: 'value', width: 22 },
    ];
    ws.addRows([
      { metric: 'Period', value: `${report.period.from.toDateString()} - ${report.period.to.toDateString()}` },
      { metric: 'Revenue (recorded)', value: report.revenue },
      { metric: 'Revenue with confirmed costs', value: report.confirmedRevenue },
      { metric: 'Revenue with estimated costs', value: report.estimatedRevenue },
      { metric: 'Revenue with unknown costs', value: report.unknownCostRevenue },
      { metric: 'Confirmed cost of goods sold', value: report.confirmedCogs },
      { metric: 'Estimated cost of goods sold', value: report.estimatedCogs },
      { metric: 'Confirmed gross profit', value: report.confirmedGrossProfit },
      { metric: 'Estimated gross profit', value: report.estimatedGrossProfit },
      { metric: 'Profit completeness', value: report.profitCompleteness },
      { metric: 'Operating expenses', value: report.expenses },
      { metric: 'Confirmed net profit', value: report.confirmedNetProfit },
      { metric: 'Money received', value: report.cashReceived },
      { metric: 'Purchases', value: report.purchases.total },
      { metric: 'Customer debts', value: report.customerDebts },
      { metric: 'Supplier debts', value: report.supplierDebts },
      { metric: 'Inventory value', value: report.inventoryValue },
      { metric: 'Sales count', value: report.salesCount },
    ]);
    const sheet2 = wb.addWorksheet('Best selling');
    sheet2.columns = [
      { header: 'Product', key: 'name', width: 30 },
      { header: 'Quantity', key: 'quantity', width: 14 },
      { header: 'Revenue', key: 'revenue', width: 16 },
      { header: 'Profit', key: 'profit', width: 16 },
    ];
    sheet2.addRows(report.bestSelling);
    const buffer = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="report-${q.period}.xlsx"`);
    return res.send(Buffer.from(buffer));
  }),
);

router.post(
  '/reports/email',
  requirePermission('report.view'),
  asyncHandler(async (req, res) => {
    const q = reportQuery(req);
    const report = await getPeriodReport(bId(req), q.period, q.from, q.to, { includeSlowMoving: false });
    const business = req.business!;
    const recipients: string[] = Array.isArray(req.body?.recipients)
      ? req.body.recipients.filter((e: unknown) => typeof e === 'string' && e.includes('@'))
      : [req.user!.email];
    const pdf = await generateReportPdf(report, business, business.currency);
    let queued = 0;
    for (const to of recipients) {
      const log = await queueEmail({
        businessId: bId(req),
        to,
        template: 'report',
        language: business.language,
        vars: {
          businessName: business.name,
          period: q.period.replace(/_/g, ' '),
          revenue: formatMoney(report.revenue, business.currency),
          cogs: formatMoney(report.cogs, business.currency),
          grossProfit: formatMoney(report.grossProfit, business.currency),
          expenses: formatMoney(report.expenses, business.currency),
          netProfit: formatMoney(report.netProfit, business.currency),
          cashReceived: formatMoney(report.cashReceived, business.currency),
        },
        attachments: [{ filename: `report-${q.period}.pdf`, contentBase64: pdf.toString('base64') }],
        relatedType: 'report',
        relatedId: `${bId(req)}:${q.period}:${to}`,
      });
      if (log) queued++;
    }
    return ok(res, { queued, recipients });
  }),
);

router.get(
  '/reports/low-stock',
  requirePermission('report.view'),
  asyncHandler(async (req, res) => ok(res, await getLowStockProducts(bId(req)))),
);

// ── Support tickets (business user) ─────────────────────────────────────
router.get(
  '/support/tickets',
  requirePermission('business.view'),
  asyncHandler(async (req, res) => {
    const tickets = await listTicketsForUser({
      email: req.user!.email,
      businessId: bId(req),
      userId: req.user!.id,
    });
    return ok(res, tickets);
  }),
);

router.post(
  '/support/tickets',
  requirePermission('business.view'),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, any>;
    const subject = String(body.subject ?? '').trim();
    const message = String(body.message ?? '').trim();
    if (!subject || !message) throw new ApiError(400, 'INVALID_TICKET', 'Subject and message are required');
    const ticket = await createSupportTicket({
      name: req.user!.name,
      email: req.user!.email,
      phone: body.phone ? String(body.phone) : req.business?.phone ?? undefined,
      subject,
      message,
      businessId: bId(req),
      userId: req.user!.id,
    });
    return created(res, ticket);
  }),
);

router.get(
  '/support/tickets/:ticketId',
  requirePermission('business.view'),
  asyncHandler(async (req, res) => {
    const ticket = await getTicketForUser(req.params.ticketId, {
      email: req.user!.email,
      businessId: bId(req),
      userId: req.user!.id,
    });
    return ok(res, ticket);
  }),
);

router.post(
  '/support/tickets/:ticketId/reply',
  requirePermission('business.view'),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, any>;
    const message = String(body.message ?? '').trim();
    if (!message) throw new ApiError(400, 'INVALID_REPLY', 'Message is required');
    const ticket = await addUserReply(req.params.ticketId, {
      body: message,
      name: req.user!.name,
      email: req.user!.email,
      businessId: bId(req),
      userId: req.user!.id,
    });
    return ok(res, ticket);
  }),
);

// ── Notifications ────────────────────────────────────────────────────────
router.get(
  '/notifications',
  requirePermission('business.view'),
  asyncHandler(async (req, res) => {
    const notifications = await prisma.notification.findMany({
      where: { businessId: bId(req), OR: [{ userId: null }, { userId: req.user!.id }] },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return ok(res, toPlain(notifications));
  }),
);

router.post(
  '/notifications/:notificationId/read',
  requirePermission('business.view'),
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: { id: req.params.notificationId, businessId: bId(req), OR: [{ userId: null }, { userId: req.user!.id }] },
      data: { readAt: new Date() },
    });
    return ok(res, { ok: true });
  }),
);

router.post(
  '/notifications/read-all',
  requirePermission('business.view'),
  asyncHandler(async (req, res) => {
    const result = await prisma.notification.updateMany({
      where: { businessId: bId(req), readAt: null, OR: [{ userId: null }, { userId: req.user!.id }] },
      data: { readAt: new Date() },
    });
    return ok(res, { ok: true, updated: result.count });
  }),
);

// ── Subscription ─────────────────────────────────────────────────────────
router.get(
  '/subscription',
  requirePermission('business.view'),
  asyncHandler(async (req, res) => {
    const state = await getSubscriptionState(bId(req));
    return ok(res, {
      subscription: toPlain(state.subscription),
      plan: toPlain(state.plan),
      access: state.access,
      limits: state.limits,
      entitlementToken: state.entitlementToken,
    });
  }),
);

router.post(
  '/subscription/payments',
  requirePermission('subscription.manage'),
  asyncHandler(async (req, res) => {
    const planId = String(req.body?.planId ?? '');
    const months = Math.max(1, Math.min(36, Number(req.body?.months ?? 1)));
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan || !plan.isActive) throw new ApiError(404, 'PLAN_NOT_FOUND', 'Subscription plan not found');
    const state = await getSubscriptionState(bId(req));
    const customPrice =
      state.subscription && state.subscription.planId === plan.id && state.subscription.customMonthlyPrice != null
        ? Number(state.subscription.customMonthlyPrice)
        : null;
    const baseAmount = effectivePriceForMonths(plan, months, customPrice);
    const requestedCurrency = String(
      req.body?.currency ?? req.business!.currency ?? config.billing.baseCurrency,
    ).toUpperCase();
    if (!(SUPPORTED_PAYMENT_CURRENCIES as readonly string[]).includes(requestedCurrency)) {
      throw new ApiError(
        400,
        'UNSUPPORTED_CURRENCY',
        `Currency ${requestedCurrency} is not supported. Use one of: ${SUPPORTED_PAYMENT_CURRENCIES.join(', ')}`,
      );
    }
    const quote = await convertCurrency(baseAmount, config.billing.baseCurrency, requestedCurrency);
    const reference = `SUB-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const payment = await prisma.subscriptionPayment.create({
      data: {
        businessId: bId(req),
        planId: plan.id,
        amount: quote.amount,
        currency: quote.currency,
        baseAmount: quote.baseAmount,
        baseCurrency: quote.baseCurrency,
        exchangeRate: quote.rate,
        months,
        provider: 'FLUTTERWAVE',
        providerReference: reference,
        status: 'PENDING',
      },
    });
    try {
      const init = await initiateFlutterwavePayment({
        reference,
        amount: quote.amount,
        currency: quote.currency,
        description: `${plan.name} subscription (${months} month(s))`,
        callbackUrl: `${config.appUrl}/subscription?reference=${reference}`,
        customerEmail: req.user!.email,
        customerName: req.user!.name,
        customerPhone: req.business?.phone ?? undefined,
        meta: { businessId: bId(req), planId: plan.id, months, baseAmount, baseCurrency: quote.baseCurrency },
      });
      await prisma.subscriptionPayment.update({
        where: { id: payment.id },
        data: { rawResponse: init.raw as never },
      });
      return created(res, {
        payment: toPlain(payment),
        reference: init.reference,
        checkoutUrl: init.checkoutUrl,
        status: init.status,
        quote,
      });
    } catch (err) {
      await prisma.subscriptionPayment
        .update({ where: { id: payment.id }, data: { status: 'FAILED' } })
        .catch(() => undefined);
      throw err;
    }
  }),
);

router.get(
  '/subscription/quote',
  requirePermission('subscription.manage'),
  asyncHandler(async (req, res) => {
    const planId = String(req.query.planId ?? '');
    const months = Math.max(1, Math.min(36, Number(req.query.months ?? 1)));
    const currency = String(req.query.currency ?? req.business!.currency ?? config.billing.baseCurrency).toUpperCase();
    if (!(SUPPORTED_PAYMENT_CURRENCIES as readonly string[]).includes(currency)) {
      throw new ApiError(
        400,
        'UNSUPPORTED_CURRENCY',
        `Currency ${currency} is not supported. Use one of: ${SUPPORTED_PAYMENT_CURRENCIES.join(', ')}`,
      );
    }
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan) throw new ApiError(404, 'PLAN_NOT_FOUND', 'Subscription plan not found');
    const state = await getSubscriptionState(bId(req));
    const customPrice =
      state.subscription && state.subscription.planId === plan.id && state.subscription.customMonthlyPrice != null
        ? Number(state.subscription.customMonthlyPrice)
        : null;
    const baseAmount = effectivePriceForMonths(plan, months, customPrice);
    const quote = await convertCurrency(baseAmount, config.billing.baseCurrency, currency);
    return ok(res, { planId: plan.id, months, ...quote });
  }),
);

router.get(
  '/subscription/payments/:reference',
  requirePermission('subscription.manage'),
  asyncHandler(async (req, res) => {
    let payment = await findSubscriptionPayment(bId(req), req.params.reference);
    if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
    if (payment.status === 'PENDING' && isFlutterwaveConfigured() && payment.providerReference) {
      try {
        const verified = await verifyPaymentByReference(payment.providerReference);
        if (verified.paid) {
          await completeSubscriptionPayment(payment.providerReference, verified.raw);
          payment = (await findSubscriptionPayment(bId(req), req.params.reference)) ?? payment;
        }
      } catch {
        // Leave as PENDING; the client can retry verification later.
      }
    }
    return ok(res, toPlain(payment));
  }),
);

// ── Offline sync ─────────────────────────────────────────────────────────
router.post(
  '/sync/push',
  requirePermission('sync.view'),
  asyncHandler(async (req, res) => {
    const operations = Array.isArray(req.body?.operations) ? req.body.operations : [];
    const deviceId = String(req.body?.deviceId ?? 'unknown-device');
    if (operations.length > 0) await assertWritable(bId(req));
    const result = await pushSync(bId(req), req.user!.id, { deviceId, operations });
    return ok(res, result);
  }),
);

router.get(
  '/sync/pull',
  requirePermission('sync.view'),
  asyncHandler(async (req, res) => {
    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId : 'unknown-device';
    const since = typeof req.query.since === 'string' ? req.query.since : null;
    const result = await pullSync(bId(req), deviceId, since);
    return ok(res, result);
  }),
);

// ── AI assistant (business-scoped) ──────────────────────────────────────
// ── Sync status (2-day interval policy) ─────────────────────────────────
router.get(
  '/sync/status',
  requirePermission('sync.view'),
  asyncHandler(async (req, res) => {
    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId : 'unknown-device';
    return ok(res, await getSyncStatus(bId(req), deviceId));
  }),
);

// ── Backup / data export ─────────────────────────────────────────────────
router.get(
  '/export',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const businessId = bId(req);
    const [
      businessRow,
      products,
      customers,
      suppliers,
      sales,
      purchases,
      payments,
      expenses,
      invoices,
      movements,
      branches,
      categories,
      brands,
      schedules,
    ] = await Promise.all([
      prisma.business.findUnique({ where: { id: businessId } }),
      prisma.product.findMany({ where: { businessId }, include: { aliases: true } }),
      prisma.customer.findMany({ where: { businessId } }),
      prisma.supplier.findMany({ where: { businessId } }),
      prisma.sale.findMany({ where: { businessId }, include: { items: true, invoice: true } }),
      prisma.purchase.findMany({ where: { businessId }, include: { items: true } }),
      prisma.payment.findMany({ where: { businessId } }),
      prisma.expense.findMany({ where: { businessId } }),
      prisma.invoice.findMany({ where: { businessId } }),
      prisma.stockMovement.findMany({ where: { businessId } }),
      prisma.branch.findMany({ where: { businessId } }),
      prisma.category.findMany({ where: { businessId } }),
      prisma.brand.findMany({ where: { businessId } }),
      prisma.reportSchedule.findMany({ where: { businessId } }),
    ]);
    const payload = {
      exportedAt: new Date().toISOString(),
      business: toPlain(businessRow),
      products: toPlain(products),
      customers: toPlain(customers),
      suppliers: toPlain(suppliers),
      sales: toPlain(sales),
      purchases: toPlain(purchases),
      payments: toPlain(payments),
      expenses: toPlain(expenses),
      invoices: toPlain(invoices),
      stockMovements: toPlain(movements),
      branches: toPlain(branches),
      categories: toPlain(categories),
      brands: toPlain(brands),
      reportSchedules: toPlain(schedules),
    };
    const body = JSON.stringify(payload, null, 2);
    await prisma.backupRecord.create({
      data: { businessId, type: 'MANUAL', status: 'COMPLETED', sizeBytes: Buffer.byteLength(body, 'utf8') },
    });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="benixms-export-${businessId}.json"`);
    return res.send(body);
  }),
);

router.get(
  '/backups',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const backups = await prisma.backupRecord.findMany({
      where: { businessId: bId(req) },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return ok(res, toPlain(backups));
  }),
);

// ── Automated report schedules ───────────────────────────────────────────
const reportScheduleSchema = z.object({
  kind: z.enum(['DAILY', 'WEEKLY', 'MONTHLY']),
  recipients: z.array(z.string().email()).min(1),
  language: z.enum(['rw', 'en', 'fr']).optional(),
  isActive: z.boolean().optional(),
});

router.get(
  '/report-schedules',
  requirePermission('report.view'),
  asyncHandler(async (req, res) => {
    const schedules = await prisma.reportSchedule.findMany({
      where: { businessId: bId(req) },
      orderBy: { createdAt: 'desc' },
    });
    return ok(res, toPlain(schedules));
  }),
);

router.post(
  '/report-schedules',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const input = reportScheduleSchema.parse(req.body);
    const schedule = await prisma.reportSchedule.create({
      data: {
        businessId: bId(req),
        kind: input.kind,
        recipients: input.recipients,
        language: input.language ?? req.business!.language,
        isActive: input.isActive ?? true,
      },
    });
    return created(res, toPlain(schedule));
  }),
);

router.patch(
  '/report-schedules/:scheduleId',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    const existing = await prisma.reportSchedule.findFirst({
      where: { id: req.params.scheduleId, businessId: bId(req) },
    });
    if (!existing) throw new ApiError(404, 'SCHEDULE_NOT_FOUND', 'Report schedule not found');
    const input = reportScheduleSchema.partial().parse(req.body);
    const schedule = await prisma.reportSchedule.update({
      where: { id: existing.id },
      data: {
        kind: input.kind,
        recipients: input.recipients,
        language: input.language,
        isActive: input.isActive,
      },
    });
    return ok(res, toPlain(schedule));
  }),
);

router.delete(
  '/report-schedules/:scheduleId',
  requirePermission('settings.manage'),
  asyncHandler(async (req, res) => {
    await prisma.reportSchedule.deleteMany({
      where: { id: req.params.scheduleId, businessId: bId(req) },
    });
    return ok(res, { ok: true });
  }),
);

router.use('/ai', aiRouter);

export default router;