import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner } from '../components/ui';

export function Suppliers() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const currency = business?.currency ?? 'RWF';
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '' });
  const [paying, setPaying] = useState<any | null>(null);
  const [pay, setPay] = useState({ amount: '', method: 'CASH' });
  const [error, setError] = useState('');

  const { data: suppliers = [], isLoading } = useQuery({
    queryKey: ['suppliers', businessId],
    queryFn: () => api.listSuppliers(businessId!),
    enabled: Boolean(businessId),
  });

  const createMut = useMutation({
    mutationFn: () =>
      api.createSupplier(businessId!, {
        name: form.name,
        phone: form.phone || undefined,
        email: form.email || undefined,
        address: form.address || undefined,
      }),
    onSuccess: () => {
      setOpen(false);
      setForm({ name: '', phone: '', email: '', address: '' });
      void qc.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (e) => setError(apiErrorMessage(e)),
  });

  const payMut = useMutation({
    mutationFn: () =>
      api.recordSupplierPayment(businessId!, paying.id, { amount: Number(pay.amount), method: pay.method }),
    onSuccess: () => {
      setPaying(null);
      setPay({ amount: '', method: 'CASH' });
      void qc.invalidateQueries();
    },
    onError: (e) => setError(apiErrorMessage(e)),
  });

  return (
    <div>
      <PageHeader
        title={t('suppliers.title')}
        actions={
          <Button onClick={() => { setError(''); setOpen(true); }}>
            <Plus className="h-4 w-4" /> {t('suppliers.add_supplier')}
          </Button>
        }
      />
      {error && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}
      <Card className="overflow-x-auto">
        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner className="h-5 w-5" /></div>
        ) : suppliers.length === 0 ? (
          <EmptyState title={t('common.no_data')} />
        ) : (
          <table className="table min-w-[560px]">
            <thead>
              <tr>
                <th>{t('common.name')}</th>
                <th>{t('customers.phone')}</th>
                <th className="text-right">{t('suppliers.amount_owed')}</th>
                <th className="text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s: any) => (
                <tr key={s.id}>
                  <td className="font-medium">{s.name}</td>
                  <td>{s.phone ?? '—'}</td>
                  <td className="text-right">
                    {Number(s.balance) > 0 ? <Badge tone="red">{formatMoney(Number(s.balance), currency)}</Badge> : formatMoney(0, currency)}
                  </td>
                  <td className="text-right">
                    <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => { setError(''); setPaying(s); }}>
                      {t('suppliers.record_payment')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('suppliers.add_supplier')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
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
        </div>
      </Modal>

      <Modal
        open={Boolean(paying)}
        onClose={() => setPaying(null)}
        title={`${t('suppliers.record_payment')} — ${paying?.name ?? ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPaying(null)}>{t('common.cancel')}</Button>
            <Button loading={payMut.isPending} onClick={() => payMut.mutate()} disabled={!pay.amount}>{t('common.save')}</Button>
          </>
        }
      >
        <div className="space-y-3">
          <ErrorText>{error}</ErrorText>
          <p className="text-sm text-slate-500">{t('suppliers.amount_owed')}: {paying ? formatMoney(Number(paying.balance), currency) : ''}</p>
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
