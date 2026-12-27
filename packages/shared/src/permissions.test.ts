import { describe, it, expect } from 'vitest';
import { hasPermission, effectivePermissions, ROLE_PERMISSIONS, PERMISSIONS } from './permissions.js';

describe('permissions', () => {
  it('owner has every permission', () => {
    for (const p of PERMISSIONS) {
      expect(hasPermission('OWNER', p)).toBe(true);
    }
  });

  it('cashier can record sales but cannot edit purchase prices or create purchases', () => {
    expect(hasPermission('CASHIER', 'sale.create')).toBe(true);
    expect(hasPermission('CASHIER', 'purchase.price_edit')).toBe(false);
    expect(hasPermission('CASHIER', 'purchase.create')).toBe(false);
  });

  it('stock manager can add purchases and adjust stock, not record sales', () => {
    expect(hasPermission('STOCK_MANAGER', 'purchase.create')).toBe(true);
    expect(hasPermission('STOCK_MANAGER', 'purchase.price_edit')).toBe(true);
    expect(hasPermission('STOCK_MANAGER', 'stock.adjust')).toBe(true);
    expect(hasPermission('STOCK_MANAGER', 'sale.create')).toBe(false);
  });

  it('accountant can view/export reports and record expenses', () => {
    expect(hasPermission('ACCOUNTANT', 'report.view')).toBe(true);
    expect(hasPermission('ACCOUNTANT', 'report.export')).toBe(true);
    expect(hasPermission('ACCOUNTANT', 'expense.create')).toBe(true);
    expect(hasPermission('ACCOUNTANT', 'sale.create')).toBe(false);
  });

  it('supports owner-defined custom permission overrides', () => {
    expect(hasPermission('CASHIER', 'sale.discount', ['sale.create', 'sale.discount'])).toBe(true);
    expect(hasPermission('CASHIER', 'purchase.create', ['sale.create', 'sale.discount'])).toBe(false);
    expect(effectivePermissions('CASHIER', ['sale.create', 'sale.discount'])).toEqual([
      'sale.create',
      'sale.discount',
    ]);
  });

  it('owner custom permissions never remove owner access', () => {
    expect(hasPermission('OWNER', 'business.manage', ['sale.create'])).toBe(true);
  });

  it('role matrices are non-empty', () => {
    for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
      expect(perms.length).toBeGreaterThan(0);
      expect(role).toBeTruthy();
    }
  });
});
