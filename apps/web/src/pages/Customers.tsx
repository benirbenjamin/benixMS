import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner } from '../components/ui';

const emptyCustomer = { name: '', phone: '', email: '', address: '', creditLimit: '0', paymentDueDays: '30' };

export function Customers() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const currency = business?.currency ?? 'RWF';
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState(emptyCustomer);
  const [paying, setPaying] = useState<any | null>(null);
  const [pay, setPay] = useState({ amount: '', method: 'CASH' });
  const [error, setError] = useState('');

  const { data: customers = [], isLoading } = useQuery({
    queryKey: ['customers', businessId],
    queryFn: () => api.listCustomers(businessId!),
    enabled: Boolean(businessId),
  });

  const createMut = useMutation({
    mutationFn: () => {
      const payload = {
        name: form.name,
        phone: form.phone || undefined,
        email: form.email || undefined,
        address: form.address || undefined,
        creditLimit: Number(form.creditLimit || 0),
        paymentDueDays: Number(form.paymentDueDays || 30),
      };
      return editing
        ? api.updateCustomer(businessId!, editing.id, payload)
        : api.createCustomer(businessId!, payload);
    },
    onSuccess: () => {
      setOpen(false);
      setEditing(null);
      setForm(emptyCustomer);
      void qc.invalidateQueries({ queryKey: ['customers'] });
      void qc.invalidateQueries({ queryKey: ['debts'] });
    },
    onError: (e) => setError(apiErrorMessage(e)),
  });

  function openEdit(customer: any) {
    setError('');
    setEditing(customer);
    setForm({
      name: customer.name ?? '',
      phone: customer.phone ?? '',
      email: customer.email ?? '',
      address: customer.address ?? '',
      creditLimit: String(Number(customer.creditLimit ?? 0)),
      paymentDueDays: String(Number(customer.paymentDueDays ?? 30)),
    });
    setOpen(true);
  }

  const payMut = useMutation({
    mutationFn: () =>
      api.recordCustomerPayment(businessId!, paying.id, { amount: Number(pay.amount), method: pay.method }),
    onSuccess: () => {
      setPaying(null);
      setPay({ amount: '', method: 'CASH' });
      void qc.invalidateQueries();
      void qc.invalidateQueries({ queryKey: ['debts'] });
    },
    onError: (e) => setError(apiErrorMessage(e)),
  });

  return (
    <div>
      <PageHeader
        title={t('customers.title')}
        actions={
          <Button onClick={() => { setError(''); setEditing(null); setForm(emptyCustomer); setOpen(true); }}>
            <Plus className="h-4 w-4" /> {t('customers.add_customer')}
          </Button>
        }
      />
      {error && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}
      <Card className="overflow-x-auto">
        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner className="h-5 w-5" /></div>
        ) : customers.length === 0 ? (
          <EmptyState title={t('common.no_data')} />
        ) : (
          <table className="table min-w-[640px]">
            <thead>
              <tr>
                <th>{t('common.name')}</th>
                <th>{t('customers.phone')}</th>
                <th className="text-right">{t('customers.outstanding_balance')}</th>
                <th className="text-right">{t('customers.credit_limit')}</th>
                <th className="text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c: any) => (
                <tr key={c.id}>
                  <td className="font-medium">{c.name}</td>
                  <td>{c.phone ?? '—'}</td>
                  <td className="text-right">
                    {Number(c.outstandingBalance) > 0 ? (
                      <Badge tone="yellow">{formatMoney(Number(c.outstandingBalance), currency)}</Badge>
                    ) : (
                      formatMoney(0, currency)
                    )}
                  </td>
                  <td className="text-right">{formatMoney(Number(c.creditLimit), currency)}</td>
                  <td className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openEdit(c)}>
                        Edit
                      </Button>
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => { setError(''); setPaying(c); }}>
                        {t('customers.record_payment')}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => { setOpen(false); setEditing(null); }}
        title={editing ? `Edit customer — ${editing.name}` : t('customers.add_customer')}
        footer={
          <>
            <Button variant="secondary" onClick={() => { setOpen(false); setEditing(null); }}>{t('common.cancel')}</Button>
            <Button loading={createMut.isPending} onClick={() => createMut.mutate()} disabled={!form.name}>{t('common.save')}</Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t('common.name')}><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          </div>
          <Field label={t('customers.phone')}><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label={t('common.email')}><Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label={t('customers.credit_limit')}><Input type="number" min="0" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: e.target.value })} /></Field>
          <Field label={t('customers.payment_due')}><Input type="number" min="0" value={form.paymentDueDays} onChange={(e) => setForm({ ...form, paymentDueDays: e.target.value })} /></Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(paying)}
        onClose={() => setPaying(null)}
        title={`${t('customers.record_payment')} — ${paying?.name ?? ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPaying(null)}>{t('common.cancel')}</Button>
            <Button loading={payMut.isPending} onClick={() => payMut.mutate()} disabled={!pay.amount}>{t('common.save')}</Button>
          </>
        }
      >
        <div className="space-y-3">
          <ErrorText>{error}</ErrorText>
          <p className="text-sm text-slate-500">
            {t('customers.outstanding_balance')}: {paying ? formatMoney(Number(paying.outstandingBalance), currency) : ''}
          </p>
          <Field label={t('common.amount')}><Input type="number" min="0" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
          <Field label={t('sales.payment_method')}>
            <Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
              <option value="CASH">CASH</option>
              <option value="MOBILE_MONEY">MOBILE_MONEY</option>
              <option value="BANK">BANK</option>
            </Select>
          </Field>
        </div>
      </Modal>
    </div>
  );
}
