import { describe, it, expect } from 'vitest';
import { generateInvoicePdf } from '../services/pdf.service.js';

describe('PDF invoice generation', () => {
  it('produces a valid PDF buffer', async () => {
    const buffer = await generateInvoicePdf({
      business: { name: 'Dukunda Shop', phone: '0788000000', email: 'shop@example.com', address: 'Kigali' },
      sale: {
        number: 'INV-000001',
        createdAt: new Date('2026-03-15T10:00:00Z'),
        items: [
          { productName: 'Rice ABC', quantity: 2, unit: 'kg', unitPrice: 2500, lineTotal: 5000 },
          { productName: 'Sugar', quantity: 1, unit: 'kg', unitPrice: 1500, lineTotal: 1500 },
        ],
        subtotal: 6500,
        discount: 0,
        total: 6500,
        amountPaid: 6500,
        balanceDue: 0,
        status: 'PAID',
      },
      customer: { name: 'Jean', email: 'jean@example.com' },
      currency: 'RWF',
    });
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(1000);
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
