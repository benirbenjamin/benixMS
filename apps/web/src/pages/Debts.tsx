import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, Wallet } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner } from '../components/ui';

export function Debts() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const currency = business?.currency ?? 'RWF';
  const [paying, setPaying] = useState<{ kind: 'customer' | 'supplier'; item: any } | null>(null);
  const [pay, setPay] = useState({ amount: '', method: 'CASH' });
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['debts', businessId],
    queryFn: () => api.debts(businessId!),
    enabled: Boolean(businessId),
  });

  const payMut = useMutation({
    mutationFn: () => {
      if (!paying) throw new Error('No debt selected');
      const payload = { amount: Number(pay.amount), method: pay.method };
      return paying.kind === 'customer'
        ? api.recordCustomerPayment(businessId!, paying.item.id, payload)
        : api.recordSupplierPayment(businessId!, paying.item.id, payload);
    },
    onSuccess: () => {
      setPaying(null);
      setPay({ amount: '', method: 'CASH' });
      setError('');
      void qc.invalidateQueries();
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  async function remind(customerId: string) {
    try {
      await api.sendDebtReminder(businessId!, { customerId });
      alert('Reminder queued');
    } catch (err) {
      alert(apiErrorMessage(err));
    }
  }

  function openPay(kind: 'customer' | 'supplier', item: any) {
    setError('');
    setPaying({ kind, item });
    const outstanding = kind === 'customer' ? Number(item.outstandingBalance ?? 0) : Number(item.balance ?? 0);
    setPay({ amount: outstanding > 0 ? String(outstanding) : '', method: 'CASH' });
  }

  if (isLoading || !data) {
    return <div className="flex justify-center py-20"><Spinner className="h-6 w-6" /></div>;
  }

  return (
    <div>
      <PageHeader title={t('nav.debts')} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="overflow-x-auto">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">{t('customers.debts')}</h2>
            <Link to="/customers" className="text-xs font-semibold text-brand-600 hover:underline">
              {t('debts.manage_customers')}
            </Link>
          </div>
          {data.customerDebts.length === 0 ? (
            <EmptyState title={t('common.no_data')} />
          ) : (
            <table className="table min-w-[560px]">
              <thead>
                <tr>
                  <th>{t('common.name')}</th>
                  <th className="text-right">{t('customers.outstanding_balance')}</th>
                  <th>{t('common.status')}</th>
                  <th className="text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {data.customerDebts.map((c: any) => (
                  <tr key={c.id}>
                    <td>
                      <Link to="/customers" className="font-medium hover:underline">{c.name}</Link>
                      {c.phone && <p className="text-xs text-slate-400">{c.phone}</p>}
                      {c.daysOverdue > 0 && <p className="text-xs text-red-500">{c.daysOverdue} days overdue</p>}
                    </td>
                    <td className="text-right">{formatMoney(c.outstandingBalance, currency)}</td>
                    <td>{c.overdue ? <Badge tone="red">{t('customers.overdue')}</Badge> : <Badge tone="yellow">Open</Badge>}</td>
                    <td className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => openPay('customer', c)}>
                          <Wallet className="h-3.5 w-3.5" /> {t('common.pay')}
                        </Button>
                        {c.email && (
                          <Button variant="ghost" className="px-2 py-1" onClick={() => void remind(c.id)} title="Send reminder">
                            <Mail className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-x-auto">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">{t('reports.supplier_debts')}</h2>
            <Link to="/suppliers" className="text-xs font-semibold text-brand-600 hover:underline">
              {t('debts.manage_suppliers')}
            </Link>
          </div>
          {data.supplierBalances.length === 0 ? (
            <EmptyState title={t('common.no_data')} />
          ) : (
            <table className="table min-w-[520px]">
              <thead>
                <tr>
                  <th>{t('common.name')}</th>
                  <th className="text-right">{t('suppliers.amount_owed')}</th>
                  <th className="text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {data.supplierBalances.map((s: any) => (
                  <tr key={s.id}>
                    <td>
                      <Link to="/suppliers" className="font-medium hover:underline">{s.name}</Link>
                      {s.phone && <p className="text-xs text-slate-400">{s.phone}</p>}
                    </td>
                    <td className="text-right">{formatMoney(s.balance, currency)}</td>
                    <td className="text-right">
                      <Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => openPay('supplier', s)}>
                        <Wallet className="h-3.5 w-3.5" /> {t('common.pay')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <Modal
        open={Boolean(paying)}
        onClose={() => setPaying(null)}
        title={`${paying?.kind === 'customer' ? t('debts.pay_customer') : t('debts.pay_supplier')} — ${paying?.item?.name ?? ''}`}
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
            {paying?.kind === 'customer' ? t('customers.outstanding_balance') : t('suppliers.amount_owed')}:{' '}
            {paying
              ? formatMoney(
                  Number(paying.kind === 'customer' ? paying.item.outstandingBalance : paying.item.balance),
                  currency,
                )
              : ''}
          </p>
          <Field label={t('common.amount')}>
            <Input type="number" min="0" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
          </Field>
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
