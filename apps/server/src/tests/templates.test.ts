import { describe, it, expect } from 'vitest';
import { renderTemplate } from '../email/templates.js';

describe('email templates', () => {
  it('renders an invoice email in Kinyarwanda', () => {
    const rendered = renderTemplate('invoice', {
      language: 'rw',
      businessName: 'Dukunda Shop',
      vars: {
        businessName: 'Dukunda Shop',
        invoiceNumber: 'INV-000001',
        customerName: 'Jean',
        total: '2,500 RWF',
        amountPaid: '2,500 RWF',
        balanceDue: '0 RWF',
        dueDate: '20/03/2026',
      },
    });
    expect(rendered.subject).toContain('INV-000001');
    expect(rendered.subject).toContain('Dukunda Shop');
    expect(rendered.subject).toContain('Fagitire');
    expect(rendered.html).toContain('Jean');
  });

  it('escapes HTML in user-supplied values', () => {
    const rendered = renderTemplate('debt_reminder', {
      language: 'en',
      vars: { customerName: '<script>alert(1)</script>', balance: '5,000 RWF' },
    });
    expect(rendered.html).not.toContain('<script>alert(1)</script>');
    expect(rendered.html).toContain('&lt;script&gt;');
  });

  it('renders a French debt reminder with the balance', () => {
    const rendered = renderTemplate('debt_reminder', {
      language: 'fr',
      vars: { customerName: 'Marie', balance: '12,000 RWF', businessName: 'Boutique' },
    });
    expect(rendered.subject).toContain('Boutique');
    expect(rendered.html).toContain('12,000 RWF');
  });

  it('renders a verification email with the link', () => {
    const rendered = renderTemplate('verify_email', {
      language: 'en',
      vars: { name: 'Alice', link: 'https://app.example.com/verify-email?token=abc' },
    });
    expect(rendered.html).toContain('verify-email?token=abc');
  });

  it('renders a report email with net profit', () => {
    const rendered = renderTemplate('report', {
      language: 'en',
      businessName: 'Acme',
      vars: {
        businessName: 'Acme',
        period: 'this month',
        revenue: '100,000 RWF',
        cogs: '70,000 RWF',
        grossProfit: '30,000 RWF',
        expenses: '10,000 RWF',
        netProfit: '20,000 RWF',
        cashReceived: '80,000 RWF',
      },
    });
    expect(rendered.html).toContain('20,000 RWF');
    expect(rendered.subject.toLowerCase()).toContain('report');
  });
});
