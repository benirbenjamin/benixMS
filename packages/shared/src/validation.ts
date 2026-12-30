import { z } from 'zod';
import { LANGUAGES, PAYMENT_METHODS, EXPENSE_CATEGORIES, BUSINESS_TYPES, STOCK_STATUSES, COST_STATUSES } from './constants.js';

const email = z.string().email();
const password = z.string().min(8, 'Password must be at least 8 characters');
const nonNeg = z.number().nonnegative();
const pos = z.number().positive();
const currency = z.string().length(3);

export const registerSchema = z.object({
  name: z.string().min(1).max(120),
  email,
  password,
  language: z.enum(LANGUAGES).default('en'),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z.object({
  token: z.string().min(10),
  password,
});

export const createBusinessSchema = z.object({
  name: z.string().min(1).max(160),
  businessType: z.enum(BUSINESS_TYPES).default('retail'),
  currency: currency.default('RWF'),
  language: z.enum(LANGUAGES).default('en'),
  phone: z.string().optional(),
  email: email.optional().or(z.literal('')),
  address: z.string().optional(),
  logoUrl: z.string().optional(),
  defaultBranchName: z.string().optional(),
});

export const updateBusinessSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  phone: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  logoUrl: z.string().nullable().optional(),
  currency: currency.optional(),
  language: z.enum(LANGUAGES).optional(),
  allowNegativeStock: z.boolean().optional(),
  costingMethod: z.enum(['WEIGHTED_AVERAGE', 'FIFO']).optional(),
  taxRate: nonNeg.optional(),
});

export const createBranchSchema = z.object({
  name: z.string().min(1).max(120),
  address: z.string().optional(),
  phone: z.string().optional(),
});

export const inviteEmployeeSchema = z.object({
  email,
  name: z.string().min(1),
  role: z.enum(['ADMIN', 'MANAGER', 'CASHIER', 'STOCK_MANAGER', 'ACCOUNTANT']),
  branchId: z.string().optional(),
  customPermissions: z.array(z.string()).optional(),
});

export const updateMemberSchema = z.object({
  role: z.enum(['ADMIN', 'MANAGER', 'CASHIER', 'STOCK_MANAGER', 'ACCOUNTANT']).optional(),
  branchId: z.string().nullable().optional(),
  customPermissions: z.array(z.string()).nullable().optional(),
  active: z.boolean().optional(),
});

export const unitConversionSchema = z.object({
  fromUnit: z.string().min(1),
  toUnit: z.string().min(1),
  factor: pos,
});

export const createProductSchema = z.object({
  name: z.string().min(1).max(200),
  sku: z.string().optional(),
  barcode: z.string().optional(),
  description: z.string().optional(),
  imageUrl: z.string().optional(),
  categoryId: z.string().optional(),
  categoryName: z.string().optional(),
  brandId: z.string().optional(),
  brandName: z.string().optional(),
  supplierId: z.string().optional(),
  unit: z.string().default('pcs'),
  purchasePrice: nonNeg.optional(),
  sellingPrice: nonNeg.default(0),
  minStockLevel: nonNeg.default(0),
  quantityOnHand: nonNeg.optional(),
  stockStatus: z.enum(STOCK_STATUSES).optional(),
  costStatus: z.enum(COST_STATUSES).optional(),
  expiryDate: z.string().optional(),
  batchNumber: z.string().optional(),
  aliases: z.array(z.string()).optional(),
  conversions: z.array(unitConversionSchema).optional(),
  isActive: z.boolean().optional(),
});

export const updateProductSchema = createProductSchema.partial();

export const customerSchema = z.object({
  name: z.string().min(1).max(160),
  phone: z.string().optional(),
  email: z.string().optional().or(z.literal('')),
  address: z.string().optional(),
  reference: z.string().optional(),
  creditLimit: nonNeg.default(0),
  paymentDueDays: z.number().int().min(0).max(365).default(30),
  notes: z.string().optional(),
});

export const supplierSchema = z.object({
  name: z.string().min(1).max(160),
  phone: z.string().optional(),
  email: z.string().optional().or(z.literal('')),
  address: z.string().optional(),
  reference: z.string().optional(),
  notes: z.string().optional(),
});

export const saleItemSchema = z.object({
  productId: z.string().min(1),
  quantity: pos,
  unit: z.string().optional(),
  unitPrice: nonNeg,
  discount: nonNeg.optional(),
  batchNumber: z.string().optional(),
});

export const createSaleSchema = z.object({
  clientId: z.string().optional(),
  branchId: z.string().optional(),
  customerId: z.string().nullable().optional(),
  items: z.array(saleItemSchema).min(1),
  discount: nonNeg.default(0),
  paymentMethod: z.enum(PAYMENT_METHODS).default('CASH'),
  amountPaid: nonNeg.optional(),
  splits: z
    .array(z.object({ method: z.enum(PAYMENT_METHODS), amount: nonNeg }))
    .optional(),
  note: z.string().optional(),
  dueDate: z.string().optional(),
});

export const updateSaleSchema = createSaleSchema.partial().extend({
  items: z.array(saleItemSchema).min(1),
});

export const purchaseItemSchema = z.object({
  productId: z.string().min(1),
  quantity: pos,
  unit: z.string().optional(),
  unitCost: nonNeg,
  costStatus: z.enum(COST_STATUSES).optional(),
  discount: nonNeg.optional(),
  expiryDate: z.string().optional(),
  batchNumber: z.string().optional(),
});

export const createPurchaseSchema = z.object({
  clientId: z.string().optional(),
  branchId: z.string().optional(),
  supplierId: z.string().nullable().optional(),
  items: z.array(purchaseItemSchema).min(1),
  reference: z.string().optional(),
  extraCosts: nonNeg.default(0),
  transportCost: nonNeg.default(0),
  paymentMethod: z.enum(PAYMENT_METHODS).default('CASH'),
  amountPaid: nonNeg.optional(),
  note: z.string().optional(),
  purchaseDate: z.string().optional(),
});

export const paymentSchema = z.object({
  clientId: z.string().optional(),
  amount: pos,
  method: z.enum(PAYMENT_METHODS).default('CASH'),
  reference: z.string().optional(),
  note: z.string().optional(),
});

export const expenseSchema = z.object({
  clientId: z.string().optional(),
  category: z.enum(EXPENSE_CATEGORIES).default('other'),
  description: z.string().min(1),
  amount: pos,
  method: z.enum(PAYMENT_METHODS).default('CASH'),
  date: z.string().optional(),
  reference: z.string().optional(),
  attachmentUrl: z.string().optional(),
  employeeId: z.string().optional(),
});

export const stockAdjustSchema = z.object({
  clientId: z.string().optional(),
  productId: z.string().min(1),
  branchId: z.string().optional(),
  /** Positive to add, negative to remove. */
  quantityDelta: z.number().refine((v) => v !== 0, 'Quantity delta must be non-zero'),
  reason: z.enum(['ADJUSTMENT', 'DAMAGED', 'EXPIRED', 'COUNT_CORRECTION', 'RETURN_TO_SUPPLIER', 'OTHER']),
  note: z.string().optional(),
});

export const stockTransferSchema = z.object({
  clientId: z.string().optional(),
  productId: z.string().min(1),
  fromBranchId: z.string().min(1),
  toBranchId: z.string().min(1),
  quantity: pos,
  note: z.string().optional(),
});

export const saleReturnSchema = z.object({
  items: z.array(z.object({ productId: z.string(), quantity: pos })),
  reason: z.string().optional(),
  refundMethod: z.enum(PAYMENT_METHODS).optional(),
});

export const stockStatusSchema = z.object({
  stockStatus: z.enum(STOCK_STATUSES),
  quantity: nonNeg.optional(),
  reason: z.string().optional(),
  note: z.string().optional(),
});

export const costCorrectionSchema = z.object({
  unitCost: nonNeg,
  costStatus: z.enum(COST_STATUSES).default('confirmed'),
  purchaseItemId: z.string().optional(),
  effectiveDate: z.string().optional(),
  note: z.string().optional(),
  recalculateSales: z.boolean().optional().default(false),
});

export const debtReminderSchema = z.object({
  customerId: z.string().min(1),
  message: z.string().optional(),
  channel: z.enum(['email']).default('email'),
});

export const reportQuerySchema = z.object({
  period: z.enum(['today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'this_year', 'custom']).default('this_month'),
  from: z.string().optional(),
  to: z.string().optional(),
  branchId: z.string().optional(),
});

export const parseDocumentSchema = z.object({
  imageBase64: z.string().min(10),
  mimeType: z.string().default('image/jpeg'),
  language: z.enum(LANGUAGES).optional(),
});

export const confirmDraftSchema = z.object({
  confirmToken: z.string().min(4),
});

export const aiChatSchema = z.object({
  conversationId: z.string().optional(),
  message: z.string().min(1),
  language: z.enum(LANGUAGES).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateBusinessInput = z.infer<typeof createBusinessSchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type CreateSaleInput = z.infer<typeof createSaleSchema>;
export type UpdateSaleInput = z.infer<typeof updateSaleSchema>;
export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;
export type ExpenseInput = z.infer<typeof expenseSchema>;
export type CustomerInput = z.infer<typeof customerSchema>;
export type SupplierInput = z.infer<typeof supplierSchema>;
