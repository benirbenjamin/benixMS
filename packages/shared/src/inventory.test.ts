import { describe, it, expect } from 'vitest';
import { convertQuantity, canFulfil, stockLevel, stockAfter } from './inventory.js';

describe('unit conversions', () => {
  const conversions = [
    { fromUnit: 'sack', toUnit: 'kg', factor: 25 },
    { fromUnit: 'kg', toUnit: 'g', factor: 1000 },
    { fromUnit: 'carton', toUnit: 'bottle', factor: 12 },
  ];

  it('converts direct units', () => {
    expect(convertQuantity(40, 'sack', 'kg', conversions)).toBe(1000);
    expect(convertQuantity(1, 'sack', 'kg', conversions)).toBe(25);
    expect(convertQuantity(1000, 'kg', 'sack', conversions)).toBe(40);
  });

  it('resolves chained conversions', () => {
    expect(convertQuantity(2, 'sack', 'g', conversions)).toBe(50000);
    expect(convertQuantity(50000, 'g', 'sack', conversions)).toBe(2);
  });

  it('converts reverse direction', () => {
    expect(convertQuantity(24, 'bottle', 'carton', conversions)).toBe(2);
  });

  it('returns null when no path exists', () => {
    expect(convertQuantity(1, 'sack', 'carton', conversions)).toBeNull();
  });

  it('returns the same quantity for identical units', () => {
    expect(convertQuantity(7, 'kg', 'kg', [])).toBe(7);
  });

  it('is case-insensitive', () => {
    expect(convertQuantity(1, 'SACK', 'KG', conversions)).toBe(25);
  });
});

describe('stock checks', () => {
  it('blocks overselling unless negative stock is allowed', () => {
    expect(canFulfil(10, 5)).toBe(true);
    expect(canFulfil(10, 11)).toBe(false);
    expect(canFulfil(10, 11, true)).toBe(true);
    expect(canFulfil(0, 1)).toBe(false);
  });

  it('classifies stock levels', () => {
    expect(stockLevel(0, 5)).toBe('out');
    expect(stockLevel(5, 5)).toBe('low');
    expect(stockLevel(6, 5)).toBe('ok');
    expect(stockLevel(3, 0)).toBe('ok');
  });

  it('applies stock deltas', () => {
    expect(stockAfter(50, -5)).toBe(45);
    expect(stockAfter(0, 50)).toBe(50);
  });
});
