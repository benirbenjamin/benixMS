export const ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'CASHIER', 'STOCK_MANAGER', 'ACCOUNTANT'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'business.view',
  'business.manage',
  'branch.manage',
  'employee.invite',
  'employee.manage',
  'device.manage',
  'product.view',
  'product.create',
  'product.update',
  'product.delete',
  'stock.view',
  'stock.adjust',
  'stock.transfer',
  'purchase.view',
  'purchase.create',
  'purchase.update',
  'purchase.return',
  'purchase.price_edit',
  'sale.view',
  'sale.create',
  'sale.return',
  'sale.refund',
  'sale.discount',
  'customer.view',
  'customer.create',
  'customer.update',
  'customer.payment',
  'supplier.view',
  'supplier.create',
  'supplier.update',
  'supplier.payment',
  'expense.view',
  'expense.create',
  'invoice.view',
  'invoice.send',
  'report.view',
  'report.export',
  'subscription.manage',
  'settings.manage',
  'ai.use',
  'sync.view',
  'audit.view',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL: Permission[] = [...PERMISSIONS];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  OWNER: ALL,
  ADMIN: ALL.filter((p) => p !== 'subscription.manage'),
  MANAGER: [
    'business.view',
    'branch.manage',
    'employee.invite',
    'device.manage',
    'product.view',
    'product.create',
    'product.update',
    'product.delete',
    'stock.view',
    'stock.adjust',
    'stock.transfer',
    'purchase.view',
    'purchase.create',
    'purchase.update',
    'purchase.return',
    'purchase.price_edit',
    'sale.view',
    'sale.create',
    'sale.return',
    'sale.refund',
    'sale.discount',
    'customer.view',
    'customer.create',
    'customer.update',
    'customer.payment',
    'supplier.view',
    'supplier.create',
    'supplier.update',
    'supplier.payment',
    'expense.view',
    'expense.create',
    'invoice.view',
    'invoice.send',
    'report.view',
    'report.export',
    'settings.manage',
    'ai.use',
    'sync.view',
    'audit.view',
  ],
  CASHIER: [
    'business.view',
    'product.view',
    'stock.view',
    'sale.view',
    'sale.create',
    'customer.view',
    'customer.create',
    'customer.payment',
    'invoice.view',
    'invoice.send',
    'ai.use',
    'sync.view',
  ],
  STOCK_MANAGER: [
    'business.view',
    'product.view',
    'product.create',
    'product.update',
    'stock.view',
    'stock.adjust',
    'stock.transfer',
    'purchase.view',
    'purchase.create',
    'purchase.update',
    'purchase.return',
    'purchase.price_edit',
    'supplier.view',
    'supplier.create',
    'supplier.update',
    'report.view',
    'ai.use',
    'sync.view',
  ],
  ACCOUNTANT: [
    'business.view',
    'sale.view',
    'purchase.view',
    'customer.view',
    'customer.payment',
    'supplier.view',
    'supplier.payment',
    'invoice.view',
    'invoice.send',
    'expense.view',
    'expense.create',
    'report.view',
    'report.export',
    'ai.use',
    'sync.view',
    'audit.view',
  ],
};

/** Effective permissions for a membership, honoring owner-defined custom overrides. */
export function effectivePermissions(role: Role, customPermissions?: string[] | null): Permission[] {
  if (role === 'OWNER') return [...ALL];
  if (customPermissions && customPermissions.length > 0) {
    return PERMISSIONS.filter((p) => customPermissions.includes(p));
  }
  return [...(ROLE_PERMISSIONS[role] ?? [])];
}

export function hasPermission(
  role: Role,
  permission: Permission,
  customPermissions?: string[] | null,
): boolean {
  if (role === 'OWNER') return true;
  if (customPermissions && customPermissions.length > 0) {
    return customPermissions.includes(permission);
  }
  return (ROLE_PERMISSIONS[role] ?? []).includes(permission);
}

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}
