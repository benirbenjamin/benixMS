import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { PAYMENT_METHODS } from '@benixms/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatDate, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner } from '../components/ui';

interface Line { productId: string; quantity: string; unitCost: string }

export function Purchases() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const currency = business?.currency ?? 'RWF';
  const [open, setOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [reference, setReference] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [amountPaid, setAmountPaid] = useState('');
  const [extraCosts, setExtraCosts] = useState('0');
  const [transportCost, setTransportCost] = useState('0');
  const [lines, setLines] = useState<Line[]>([]);
  const [pick, setPick] = useState('');
  const [error, setError] = useState('');

  const { data: purchases = [], isLoading } = useQuery({
    queryKey: ['purchases', businessId],
    queryFn: () => api.listPurchases(businessId!),
    enabled: Boolean(businessId),
  });
  const { data: products = [] } = useQuery({
    queryKey: ['products', businessId, 'all'],
    queryFn: () => api.listProducts(businessId!),
    enabled: Boolean(businessId),
  });
  const { data: suppliers = [] } = useQuery({
    queryKey: ['suppliers', businessId],
    queryFn: () => api.listSuppliers(businessId!),
    enabled: Boolean(businessId),
  });

  function addLine() {
    const product = products.find((p: any) => p.id === pick);
    if (!product) return;
    setLines((prev) => [
      ...prev,
      { productId: product.id, quantity: '1', unitCost: String(product.purchasePrice ?? 0) },
    ]);
    setPick('');
  }

  const saveMut = useMutation({
    mutationFn: () =>
      api.createPurchase(businessId!, {
        supplierId: supplierId || null,
        reference: reference || undefined,
        paymentMethod,
        amountPaid: amountPaid !== '' ? Number(amountPaid) : undefined,
        extraCosts: Number(extraCosts || 0),
        transportCost: Number(transportCost || 0),
        items: lines.map((l) => ({
          productId: l.productId,
          quantity: Number(l.quantity),
          unitCost: Number(l.unitCost),
        })),
      }),
    onSuccess: () => {
      setOpen(false);
      setLines([]);
      setReference('');
      setAmountPaid('');
      setExtraCosts('0');
      setTransportCost('0');
      setSupplierId('');
      void qc.invalidateQueries();
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  const total = lines.reduce((a, l) => a + Number(l.quantity || 0) * Number(l.unitCost || 0), 0) + Number(extraCosts || 0) + Number(transportCost || 0);

  return (
    <div>
      <PageHeader
        title={t('purchases.history')}
        actions={
          <Button onClick={() => { setError(''); setOpen(true); }}>
            <Plus className="h-4 w-4" /> {t('purchases.new_purchase')}
          </Button>
        }
      />
      {error && !open && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}
      <Card className="overflow-x-auto">
        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner className="h-5 w-5" /></div>
        ) : purchases.length === 0 ? (
          <EmptyState title={t('common.no_data')} />
        ) : (
          <table className="table min-w-[680px]">
            <thead>
              <tr>
                <th>#</th>
                <th>{t('common.date')}</th>
                <th>{t('purchases.supplier')}</th>
                <th className="text-right">{t('common.total')}</th>
                <th className="text-right">Balance</th>
                <th>{t('common.status')}</th>
              </tr>
            </thead>
            <tbody>
              {purchases.map((p: any) => (
                <tr key={p.id}>
                  <td className="font-medium">{p.number}</td>
                  <td>{formatDate(p.purchaseDate)}</td>
                  <td>{p.supplier?.name ?? '—'}</td>
                  <td className="text-right">{formatMoney(Number(p.total), currency)}</td>
                  <td className="text-right">{formatMoney(Number(p.balanceDue), currency)}</td>
                  <td>
                    <Badge tone={Number(p.balanceDue) <= 0 ? 'green' : 'yellow'}>
                      {Number(p.balanceDue) <= 0 ? 'PAID' : 'UNPAID'}
                    </Badge>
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
        title={t('purchases.new_purchase')}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button loading={saveMut.isPending} onClick={() => saveMut.mutate()} disabled={lines.length === 0}>
              {t('purchases.record_purchase')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <ErrorText>{error}</ErrorText>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('purchases.supplier')}>
              <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">—</option>
                {suppliers.map((s: any) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </Select>
            </Field>
            <Field label={t('purchases.reference')}>
              <Input value={reference} onChange={(e) => setReference(e.target.value)} />
            </Field>
          </div>

          <div className="flex gap-2">
            <Select value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Select product</option>
              {products.map((p: any) => (
                <option key={p.id} value={p.id}>{p.name} ({p.unit})</option>
              ))}
            </Select>
            <Button variant="secondary" onClick={addLine} disabled={!pick}>
              <Plus className="h-4 w-4" />
            </Button>
          </div>

          {lines.length > 0 && (
            <div className="space-y-2">
              {lines.map((l, idx) => {
                const product = products.find((p: any) => p.id === l.productId);
                return (
                  <div key={idx} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm">{product?.name}</span>
                    <Input
                      type="number"
                      min="0.001"
                      step="any"
                      value={l.quantity}
                      onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)))}
                      className="w-24 py-1"
                    />
                    <Input
                      type="number"
                      min="0"
                      step="any"
                      value={l.unitCost}
                      onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, unitCost: e.target.value } : x)))}
                      className="w-28 py-1"
                    />
                    <button className="text-red-500" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('purchases.transport_cost')}>
              <Input type="number" min="0" value={transportCost} onChange={(e) => setTransportCost(e.target.value)} />
            </Field>
            <Field label={t('purchases.extra_costs')}>
              <Input type="number" min="0" value={extraCosts} onChange={(e) => setExtraCosts(e.target.value)} />
            </Field>
            <Field label={t('sales.payment_method')}>
              <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                {PAYMENT_METHODS.filter((m) => m !== 'SPLIT').map((m) => (
                  <option key={m} value={m}>{m.replace('_', ' ')}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('sales.amount_paid')}>
              <Input type="number" min="0" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} placeholder={paymentMethod === 'CREDIT' ? '0' : String(total)} />
            </Field>
            <div className="flex items-end justify-end">
              <p className="text-base font-bold">{t('common.total')}: {formatMoney(total, currency)}</p>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
