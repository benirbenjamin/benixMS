import { z } from 'zod';
import { PAYMENT_METHODS, EXPENSE_CATEGORIES, STOCK_STATUSES, COST_STATUSES } from './constants.js';

export const PERIODS = [
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'this_year',
  'custom',
] as const;
export type Period = (typeof PERIODS)[number];

const period = z.object({
  period: z.enum(PERIODS).default('this_month'),
  from: z.string().optional(),
  to: z.string().optional(),
});

const paymentMethod = z.enum(PAYMENT_METHODS);

const lineRef = {
  productId: z.string().optional(),
  productName: z.string().optional(),
};

/** Zod schemas for every AI tool argument. Converted to JSON schema on the server. */
export const aiToolSchemas = {
  search_products: z.object({
    query: z.string().min(1),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  get_product_details: z.object({
    productId: z.string().optional(),
    name: z.string().optional(),
  }),
  get_stock_balance: z.object({
    productId: z.string().optional(),
    productName: z.string().optional(),
    categoryName: z.string().optional(),
  }),
  get_sales_summary: period,
  get_profit_summary: period,
  get_trending_products: z.object({
    period: z.enum(PERIODS).default('this_month'),
    limit: z.number().int().min(1).max(20).optional(),
    direction: z.enum(['up', 'down', 'all']).default('all'),
  }),
  get_low_stock_products: z.object({}),
  get_expiring_products: z.object({ days: z.number().int().min(1).max(365).optional() }),
  get_customer_debts: z.object({
    customerId: z.string().optional(),
    customerName: z.string().optional(),
    overdueOnly: z.boolean().optional(),
  }),
  get_customer_balance: z.object({
    customerId: z.string().optional(),
    customerName: z.string().optional(),
  }),
  get_supplier_balances: z.object({
    supplierId: z.string().optional(),
    supplierName: z.string().optional(),
  }),
  list_invoices: z.object({
    customerId: z.string().optional(),
    customerName: z.string().optional(),
    status: z.enum(['PAID', 'PARTIAL', 'UNPAID', 'OVERDUE']).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  get_business_report: period,
  get_subscription_status: z.object({}),
  get_product_cost_history: z.object({
    productId: z.string().optional(),
    productName: z.string().optional(),
  }),
  get_product_profit: z.object({
    productId: z.string().optional(),
    productName: z.string().optional(),
    ...period.shape,
  }),
  get_incomplete_records: z.object({}),

  // Draft-producing tools (never commit — a confirmation endpoint commits):
  create_sale_draft: z.object({
    items: z
      .array(
        z.object({
          ...lineRef,
          quantity: z.number().positive(),
          unit: z.string().optional(),
          unitPrice: z.number().nonnegative().optional(),
          discount: z.number().nonnegative().optional(),
        }),
      )
      .min(1),
    customerId: z.string().optional(),
    customerName: z.string().optional(),
    paymentMethod: paymentMethod.optional(),
    amountPaid: z.number().nonnegative().optional(),
    discount: z.number().nonnegative().optional(),
    note: z.string().optional(),
  }),
  create_purchase_draft: z.object({
    items: z
      .array(
        z.object({
          ...lineRef,
          quantity: z.number().positive(),
          unit: z.string().optional(),
          unitCost: z.number().nonnegative(),
          costStatus: z.enum(COST_STATUSES).optional(),
          discount: z.number().nonnegative().optional(),
        }),
      )
      .min(1),
    supplierId: z.string().optional(),
    supplierName: z.string().optional(),
    paymentMethod: paymentMethod.optional(),
    amountPaid: z.number().nonnegative().optional(),
    extraCosts: z.number().nonnegative().optional(),
    purchaseDate: z.string().optional(),
    note: z.string().optional(),
  }),
  create_stock_status_draft: z.object({
    productId: z.string().optional(),
    productName: z.string().optional(),
    stockStatus: z.enum(STOCK_STATUSES),
    quantity: z.number().nonnegative().optional(),
    reason: z.string().optional(),
    note: z.string().optional(),
  }),
  create_cost_correction_draft: z.object({
    productId: z.string().optional(),
    productName: z.string().optional(),
    unitCost: z.number().nonnegative(),
    costStatus: z.enum(COST_STATUSES).default('confirmed'),
    purchaseItemId: z.string().optional(),
    effectiveDate: z.string().optional(),
    note: z.string().optional(),
    recalculateSales: z.boolean().optional(),
  }),
  update_product_draft: z.object({
    productId: z.string().optional(),
    productName: z.string().optional(),
    name: z.string().min(1).optional(),
    unit: z.string().optional(),
    sellingPrice: z.number().nonnegative().optional(),
    purchasePrice: z.number().nonnegative().optional(),
    costStatus: z.enum(COST_STATUSES).optional(),
    minStockLevel: z.number().nonnegative().optional(),
    categoryName: z.string().optional(),
    brandName: z.string().optional(),
    description: z.string().optional(),
    sku: z.string().optional(),
    barcode: z.string().optional(),
    aliases: z.array(z.string()).optional(),
    reason: z.string().optional(),
  }),
  create_payment_draft: z.object({
    counterpartyType: z.enum(['customer', 'supplier']),
    counterpartyId: z.string().optional(),
    counterpartyName: z.string().optional(),
    amount: z.number().positive(),
    method: paymentMethod.optional(),
    note: z.string().optional(),
  }),
  create_expense_draft: z.object({
    category: z.enum(EXPENSE_CATEGORIES).default('other'),
    description: z.string().min(1),
    amount: z.number().positive(),
    method: paymentMethod.optional(),
    date: z.string().optional(),
  }),

  // Catalog changes (also draft-only; committed after user confirmation):
  create_product: z.object({
    name: z.string().min(1),
    unit: z.string().optional(),
    purchasePrice: z.number().nonnegative().optional(),
    costStatus: z.enum(COST_STATUSES).optional(),
    sellingPrice: z.number().nonnegative(),
    minStockLevel: z.number().nonnegative().optional(),
    quantityOnHand: z.number().nonnegative().optional(),
    stockStatus: z.enum(STOCK_STATUSES).optional(),
    categoryName: z.string().optional(),
    sku: z.string().optional(),
    barcode: z.string().optional(),
    aliases: z.array(z.string()).optional(),
  }),
  create_customer: z.object({
    name: z.string().min(1),
    phone: z.string().optional(),
    email: z.string().optional(),
  }),
  create_supplier: z.object({
    name: z.string().min(1),
    phone: z.string().optional(),
    email: z.string().optional(),
  }),
} as const;

export type AiToolName = keyof typeof aiToolSchemas;

export const aiToolDescriptions: Record<AiToolName, string> = {
  search_products:
    'Search the business inventory by product name, alias, brand, SKU or barcode. Returns matching products with prices and stock.',
  get_product_details: 'Get full details for a single product by id or name.',
  get_stock_balance: 'Get current stock quantity and value for one product or all products, optionally by category.',
  get_sales_summary: 'Summarize sales for a period: count, revenue, products sold, payment breakdown.',
  get_profit_summary:
    'Summarize revenue, cost of goods sold, gross profit and net profit (after expenses) for a period.',
  get_trending_products:
    'Compare product sales in the period against the previous equivalent period to find rising or falling products.',
  get_low_stock_products: 'List products at or below their minimum stock level.',
  get_expiring_products: 'List products with expiry dates within the given number of days.',
  get_customer_debts: 'List customers with outstanding balances, optionally overdue only.',
  get_customer_balance: 'Get one customer outstanding balance and recent payment/credit summary.',
  get_supplier_balances: 'List suppliers and how much the business owes them.',
  list_invoices: 'Find invoices by customer or payment status.',
  get_business_report: 'Generate a business performance report for a period from real records.',
  get_subscription_status: 'Get the current subscription status, plan and remaining days.',
  get_product_cost_history:
    'Get purchase price history and analytics for a product: previous/latest/highest/lowest/average purchase cost, supplier price differences, total spent and margin impact. Never invents missing costs.',
  get_product_profit:
    'Get product-level profit analytics for a period, separating confirmed profit, estimated profit and sales with unknown cost basis.',
  get_incomplete_records:
    'List products with unknown stock or unknown/estimated cost and sales whose cost is unknown and need attention.',
  create_sale_draft:
    'Prepare a sale for user confirmation. NEVER commits the sale. Provide products (id or name), quantities, unit price if known, customer, payment method and amount paid. Returns a draft with totals and a confirm step.',
  create_purchase_draft:
    'Prepare a purchase for user confirmation. NEVER commits the purchase. Provide items, quantities, unit costs, supplier, payment and extra costs.',
  create_payment_draft:
    'Prepare a customer or supplier payment for user confirmation. NEVER commits the payment.',
  create_expense_draft: 'Prepare an operating expense for user confirmation. NEVER commits the expense.',
  create_stock_status_draft:
    'Prepare a stock status change (not_counted, partially_counted, known with confirmed quantity, out_of_stock) for user confirmation. NEVER commits the change.',
  create_cost_correction_draft:
    'Prepare a historical purchase cost correction for user confirmation. Can optionally recalculate affected sales with unknown costs. NEVER commits the correction.',
  update_product_draft:
    'Prepare a product change (selling price, purchase cost, name, unit, category, brand, min stock, aliases, barcode, etc.) for user confirmation. NEVER commits the change — the user must confirm first.',
  create_product:
    'Prepare a new product for user confirmation. NEVER commits the product until the user confirms. Never assume unknown purchase cost is zero or unknown stock is zero.',
  create_customer: 'Register a new customer.',
  create_supplier: 'Register a new supplier.',
};

// ── Draft shapes returned to the client for the confirmation UI ──────────
export type DraftKind =
  | 'sale'
  | 'purchase'
  | 'payment'
  | 'expense'
  | 'stock_status'
  | 'cost_correction'
  | 'product_create'
  | 'product_update';

export interface DraftLine {
  productId?: string;
  productName: string;
  quantity: number;
  unit?: string;
  unitPrice?: number;
  unitCost?: number;
  discount?: number;
  lineTotal?: number;
  availableStock?: number | null;
  needsReview?: boolean;
}

export interface BaseDraft {
  id: string;
  kind: DraftKind;
  status: 'pending' | 'confirmed' | 'cancelled' | 'expired';
  createdAt: string;
  expiresAt: string;
}

export interface SaleDraft extends BaseDraft {
  kind: 'sale';
  customerId?: string | null;
  customerName?: string | null;
  lines: DraftLine[];
  subtotal: number;
  discount: number;
  total: number;
  estimatedCogs: number;
  estimatedGrossProfit: number;
  paymentMethod: string;
  amountPaid: number;
  note?: string;
}

export interface PurchaseDraft extends BaseDraft {
  kind: 'purchase';
  supplierId?: string | null;
  supplierName?: string | null;
  lines: DraftLine[];
  itemsSubtotal: number;
  extraCosts: number;
  total: number;
  paymentMethod: string;
  amountPaid: number;
  note?: string;
}

export interface PaymentDraft extends BaseDraft {
  kind: 'payment';
  counterpartyType: 'customer' | 'supplier';
  counterpartyId: string;
  counterpartyName: string;
  amount: number;
  method: string;
  previousBalance: number;
  newBalance: number;
  note?: string;
}

export interface ExpenseDraft extends BaseDraft {
  kind: 'expense';
  category: string;
  description: string;
  amount: number;
  method: string;
  date: string;
}

export interface StockStatusDraft extends BaseDraft {
  kind: 'stock_status';
  productId: string;
  productName: string;
  stockStatus: (typeof STOCK_STATUSES)[number];
  quantity?: number;
  reason?: string;
  note?: string;
}

export interface CostCorrectionDraft extends BaseDraft {
  kind: 'cost_correction';
  productId: string;
  productName: string;
  unitCost: number;
  costStatus: (typeof COST_STATUSES)[number];
  purchaseItemId?: string;
  effectiveDate?: string;
  note?: string;
  recalculateSales?: boolean;
}

export interface ProductCreateDraft extends BaseDraft {
  kind: 'product_create';
  product: Record<string, unknown>;
}

export interface ProductUpdateDraft extends BaseDraft {
  kind: 'product_update';
  productId: string;
  productName: string;
  changes: Record<string, unknown>;
  reason?: string;
}

export type AnyDraft =
  | SaleDraft
  | PurchaseDraft
  | PaymentDraft
  | ExpenseDraft
  | StockStatusDraft
  | CostCorrectionDraft
  | ProductCreateDraft
  | ProductUpdateDraft;
