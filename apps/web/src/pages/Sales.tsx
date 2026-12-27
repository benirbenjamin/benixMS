import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Mail } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatDateTime, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, ErrorText, Input, Modal, PageHeader, Spinner } from '../components/ui';

export function Sales() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const currency = business?.currency ?? 'RWF';
  const { data: sales = [], isLoading } = useQuery({
    queryKey: ['sales', businessId],
    queryFn: () => api.listSales(businessId!, { take: 100 }),
    enabled: Boolean(businessId),
  });
  const qc = useQueryClient();
  const [returning, setReturning] = useState<any | null>(null);
  const [returnQty, setReturnQty] = useState<Record<string, string>>({});
  const [returnError, setReturnError] = useState('');

  const returnMut = useMutation({
    mutationFn: () => {
      const items = Object.entries(returnQty)
        .map(([productId, qty]) => ({ productId, quantity: Number(qty) }))
        .filter((i) => i.quantity > 0);
      return api.returnSale(businessId!, returning.id, { items, refundMethod: 'CASH' });
    },
    onSuccess: () => {
      setReturning(null);
      setReturnQty({});
      setReturnError('');
      void qc.invalidateQueries();
    },
    onError: (err) => setReturnError(apiErrorMessage(err)),
  });

  async function openInvoice(saleId: string) {
    const blob = await api.download(`/api/businesses/${businessId}/sales/${saleId}/invoice.pdf`);
    window.open(URL.createObjectURL(blob), '_blank');
  }

  async function emailInvoice(saleId: string) {
    try {
      await api.emailInvoice(businessId!, saleId);
      alert(t('sales.invoice_sent'));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to queue email');
    }
  }

  return (
    <div>
      <PageHeader title={t('sales.history')} />
      <Card className="overflow-x-auto">
        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner className="h-5 w-5" /></div>
        ) : sales.length === 0 ? (
          <EmptyState title={t('common.no_data')} />
        ) : (
          <table className="table min-w-[760px]">
            <thead>
              <tr>
                <th>#</th>
                <th>{t('common.date')}</th>
                <th>Customer</th>
                <th className="text-right">{t('common.total')}</th>
                <th className="text-right">{t('sales.amount_paid')}</th>
                <th className="text-right">Balance</th>
                <th>{t('common.status')}</th>
                <th className="text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {sales.map((s: any) => {
                const paid = Number(s.balanceDue) <= 0;
                return (
                  <tr key={s.id}>
                    <td className="font-medium">{s.number}</td>
                    <td>{formatDateTime(s.createdAt)}</td>
                    <td>{s.customer?.name ?? t('sales.walk_in_customer')}</td>
                    <td className="text-right">{formatMoney(Number(s.total), currency)}</td>
                    <td className="text-right">{formatMoney(Number(s.amountPaid), currency)}</td>
                    <td className="text-right">{formatMoney(Number(s.balanceDue), currency)}</td>
                    <td>
                      <Badge tone={paid ? 'green' : Number(s.amountPaid) > 0 ? 'yellow' : 'red'}>
                        {paid ? 'PAID' : Number(s.amountPaid) > 0 ? 'PARTIAL' : 'UNPAID'}
                      </Badge>
                    </td>
                    <td className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          className="px-2 py-1 text-xs"
                          onClick={() => {
                            setReturnError('');
                            setReturnQty({});
                            setReturning(s);
                          }}
                        >
                          {t('sales.return')}
                        </Button>
                        <Button variant="ghost" className="px-2 py-1" onClick={() => void openInvoice(s.id)} title="Invoice PDF">
                          <Download className="h-4 w-4" />
                        </Button>
                        {s.customer && (
                          <Button variant="ghost" className="px-2 py-1" onClick={() => void emailInvoice(s.id)} title={t('sales.email_invoice')}>
                            <Mail className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <Modal
        open={Boolean(returning)}
        onClose={() => setReturning(null)}
        title={`${t('sales.return')} — ${returning?.number ?? ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReturning(null)}>{t('common.cancel')}</Button>
            <Button loading={returnMut.isPending} onClick={() => returnMut.mutate()}>{t('common.confirm')}</Button>
          </>
        }
      >
        {returning && (
          <div className="space-y-3">
            <ErrorText>{returnError}</ErrorText>
            {returning.items.map((it: any) => (
              <div key={it.id} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {it.productName} — sold {Number(it.quantity)} {it.unit}
                </span>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="0"
                  className="w-24 py-1"
                  value={returnQty[it.productId] ?? ''}
                  onChange={(e) => setReturnQty({ ...returnQty, [it.productId]: e.target.value })}
                />
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
