export const LANGUAGES = ['rw', 'en', 'fr'] as const;
export type Language = (typeof LANGUAGES)[number];

export const PAYMENT_METHODS = ['CASH', 'MOBILE_MONEY', 'BANK', 'CREDIT', 'SPLIT'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const BUSINESS_TYPES = [
  'retail',
  'supermarket',
  'wholesale',
  'distributor',
  'pharmacy',
  'warehouse',
  'grocery',
  'hardware',
  'clothing',
  'restaurant',
  'other',
] as const;

export const EXPENSE_CATEGORIES = [
  'rent',
  'transport',
  'salaries',
  'electricity',
  'water',
  'internet',
  'maintenance',
  'packaging',
  'other',
] as const;

export const UNITS: { value: string; category: 'count' | 'weight' | 'volume'; label: string }[] = [
  { value: 'pcs', category: 'count', label: 'Pieces' },
  { value: 'dozen', category: 'count', label: 'Dozen' },
  { value: 'pack', category: 'count', label: 'Pack' },
  { value: 'box', category: 'count', label: 'Box' },
  { value: 'carton', category: 'count', label: 'Carton' },
  { value: 'sack', category: 'count', label: 'Sack' },
  { value: 'bottle', category: 'count', label: 'Bottle' },
  { value: 'kg', category: 'weight', label: 'Kilograms' },
  { value: 'g', category: 'weight', label: 'Grams' },
  { value: 'L', category: 'volume', label: 'Litres' },
  { value: 'mL', category: 'volume', label: 'Millilitres' },
];

export const STOCK_STATUSES = ['not_counted', 'partially_counted', 'known', 'out_of_stock'] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];

export const COST_STATUSES = ['confirmed', 'estimated', 'unknown'] as const;
export type CostStatus = (typeof COST_STATUSES)[number];

export const COSTING_METHODS = ['WEIGHTED_AVERAGE', 'FIFO'] as const;
export type CostingMethod = (typeof COSTING_METHODS)[number];

export const SYNC = {
  /** Configured max interval between successful syncs before restricting new transactions. */
  MAX_INTERVAL_DAYS: 2,
  /** Pending AI draft lifetime before it expires. */
  AI_DRAFT_TTL_MINUTES: 30,
} as const;

export const DEFAULT_GRACE_DAYS = 14;
