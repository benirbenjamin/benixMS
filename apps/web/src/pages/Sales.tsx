import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Mail, MessageCircle, Pencil, Plus, Trash2 } from 'lucide-react';
import { PAYMENT_METHODS } from '@benixms/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatDateTime, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner } from '../components/ui';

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
  const [editing, setEditing] = useState<any | null>(null);
  const [editError, setEditError] = useState('');
  const [productToAdd, setProductToAdd] = useState('');
  const [editForm, setEditForm] = useState({
    customerId: '',
    discount: '0',
    paymentMethod: 'CASH',
    amountPaid: '0',
    items: [] as {
      productId: string;
      productName: string;
      quantity: string;
      unit: string;
      unitPrice: string;
      discount: string;
    }[],
  });
  const { data: customers = [] } = useQuery({
    queryKey: ['customers', businessId],
    queryFn: () => api.listCustomers(businessId!),
    enabled: Boolean(businessId),
  });
  const { data: editProducts = [] } = useQuery({
    queryKey: ['products', businessId, 'sale-edit'],
    queryFn: () => api.listProducts(businessId!, { take: 500 }),
    enabled: Boolean(businessId && editing),
  });

  function openEdit(sale: any) {
    setEditError('');
    setProductToAdd('');
    setEditing(sale);
    setEditForm({
      customerId: sale.customerId ?? sale.customer?.id ?? '',
      discount: String(Number(sale.discount ?? 0)),
      paymentMethod: sale.paymentMethod ?? 'CASH',
      amountPaid: String(Number(sale.amountPaid ?? 0)),
      items: (sale.items ?? []).map((it: any) => ({
        productId: it.productId,
        productName: it.productName,
        quantity: String(Number(it.enteredQuantity ?? it.quantity)),
        unit: it.unit ?? 'pcs',
        unitPrice: String(Number(it.unitPrice)),
        discount: String(Number(it.discount ?? 0)),
      })),
    });
  }

  function addEditProduct(productId: string) {
    const product = editProducts.find((p: any) => p.id === productId);
    setProductToAdd('');
    if (!product) return;
    setEditForm((prev) => {
      const existing = prev.items.find((i) => i.productId === product.id);
      if (existing) {
        return {
          ...prev,
          items: prev.items.map((i) =>
            i.productId === product.id ? { ...i, quantity: String(Number(i.quantity) + 1) } : i,
          ),
        };
      }
      return {
        ...prev,
        items: [
          ...prev.items,
          {
            productId: product.id,
            productName: product.name,
            quantity: '1',
            unit: product.unit ?? 'pcs',
            unitPrice: String(Number(product.sellingPrice ?? 0)),
            discount: '0',
          },
        ],
      };
    });
  }

  const updateMut = useMutation({
    mutationFn: () =>
      api.updateSale(businessId!, editing!.id, {
        customerId: editForm.customerId || null,
        items: editForm.items.map((it) => ({
          productId: it.productId,
          quantity: Number(it.quantity),
          unit: it.unit,
          unitPrice: Number(it.unitPrice),
          discount: Number(it.discount || 0),
        })),
        discount: Number(editForm.discount || 0),
        paymentMethod: editForm.paymentMethod,
        amountPaid: editForm.amountPaid === '' ? undefined : Number(editForm.amountPaid),
      }),
    onSuccess: () => {
      setEditing(null);
      setEditError('');
      void qc.invalidateQueries();
    },
    onError: (err) => setEditError(apiErrorMessage(err)),
  });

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

  async function whatsappInvoice(s: any) {
    try {
      const res = await api.whatsappInvoice(businessId!, s.id, { phone: s.customer?.phone });
      if (res.sent) alert('Invoice sent on WhatsApp');
      else alert(res.skipped ?? res.error ?? 'WhatsApp message was not sent');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to send WhatsApp message');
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
                <th className="text-right">Profit</th>
                <th>{t('common.status')}</th>
                <th className="text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {sales.map((s: any) => {
                const paid = Number(s.balanceDue) <= 0;
                const costStatus = s.costStatus ?? 'confirmed';
                return (
                  <tr key={s.id}>
                    <td className="font-medium">{s.number}</td>
                    <td>{formatDateTime(s.createdAt)}</td>
                    <td>{s.customer?.name ?? t('sales.walk_in_customer')}</td>
                    <td className="text-right">{formatMoney(Number(s.total), currency)}</td>
                    <td className="text-right">{formatMoney(Number(s.amountPaid), currency)}</td>
                    <td className="text-right">{formatMoney(Number(s.balanceDue), currency)}</td>
                    <td className="text-right text-xs">
                      {Number(s.confirmedRevenue ?? 0) > 0 && (
                        <div className="text-emerald-700 dark:text-emerald-400">
                          Confirmed: {formatMoney(Number(s.confirmedGrossProfit ?? 0), currency)}
                        </div>
                      )}
                      {Number(s.estimatedRevenue ?? 0) > 0 && (
                        <div className="text-amber-600">
                          Estimated: {formatMoney(Number(s.estimatedGrossProfit ?? 0), currency)}
                        </div>
                      )}
                      {(costStatus === 'unknown' || Number(s.unknownCostRevenue ?? 0) > 0) && (
                        <div className="text-amber-600">
                          {Number(s.unknownCostRevenue ?? 0) > 0
                            ? `Not determined: ${formatMoney(Number(s.unknownCostRevenue), currency)} revenue`
                            : 'Not determined'}
                        </div>
                      )}
                      {costStatus === 'confirmed' && Number(s.confirmedRevenue ?? 0) === 0 && Number(s.estimatedRevenue ?? 0) === 0 && (
                        <div>{formatMoney(Number(s.confirmedGrossProfit ?? s.grossProfit ?? 0), currency)}</div>
                      )}
                    </td>
                    <td>
                      <Badge tone={paid ? 'green' : Number(s.amountPaid) > 0 ? 'yellow' : 'red'}>
                        {paid ? 'PAID' : Number(s.amountPaid) > 0 ? 'PARTIAL' : 'UNPAID'}
                      </Badge>
                    </td>
                    <td className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" className="px-2 py-1" onClick={() => openEdit(s)} title={t('common.edit')}>
                          <Pencil className="h-4 w-4" />
                        </Button>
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
                        {s.customer?.phone && (
                          <Button variant="ghost" className="px-2 py-1" onClick={() => void whatsappInvoice(s)} title="Send invoice on WhatsApp">
                            <MessageCircle className="h-4 w-4" />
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
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`${t('common.edit')} — ${editing?.number ?? ''}`}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
            <Button
              loading={updateMut.isPending}
              onClick={() => updateMut.mutate()}
              disabled={editForm.items.length === 0}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        {editing && (
          <div className="space-y-3">
            <ErrorText>{editError}</ErrorText>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('sales.select_customer')}>
                <Select
                  value={editForm.customerId}
                  onChange={(e) => setEditForm({ ...editForm, customerId: e.target.value })}
                >
                  <option value="">{t('sales.walk_in_customer')}</option>
                  {customers.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('sales.payment_method')}>
                <Select
                  value={editForm.paymentMethod}
                  onChange={(e) => setEditForm({ ...editForm, paymentMethod: e.target.value })}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m.replace('_', ' ')}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-500">Items</p>
              {editForm.items.length === 0 && (
                <p className="text-xs text-slate-400">Add at least one product.</p>
              )}
              {editForm.items.map((it, index) => (
                <div key={it.productId} className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-4 min-w-0">
                    <p className="truncate text-sm font-medium">{it.productName}</p>
                    <p className="text-xs text-slate-400">{it.unit}</p>
                  </div>
                  <Input
                    type="number"
                    min="0.001"
                    step="any"
                    className="col-span-2 py-1 text-xs"
                    aria-label="quantity"
                    value={it.quantity}
                    onChange={(e) => {
                      const items = [...editForm.items];
                      items[index] = { ...it, quantity: e.target.value };
                      setEditForm({ ...editForm, items });
                    }}
                  />
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    className="col-span-2 py-1 text-xs"
                    aria-label="unit price"
                    value={it.unitPrice}
                    onChange={(e) => {
                      const items = [...editForm.items];
                      items[index] = { ...it, unitPrice: e.target.value };
                      setEditForm({ ...editForm, items });
                    }}
                  />
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    className="col-span-2 py-1 text-xs"
                    aria-label="discount"
                    value={it.discount}
                    onChange={(e) => {
                      const items = [...editForm.items];
                      items[index] = { ...it, discount: e.target.value };
                      setEditForm({ ...editForm, items });
                    }}
                  />
                  <button
                    type="button"
                    className="col-span-2 text-right text-red-500"
                    onClick={() =>
                      setEditForm({ ...editForm, items: editForm.items.filter((_, i) => i !== index) })
                    }
                    title={t('common.delete')}
                  >
                    <Trash2 className="ml-auto h-4 w-4" />
                  </button>
                </div>
              ))}
              <div className="flex items-center gap-2 pt-1">
                <div className="min-w-[220px] flex-1">
                  <Select value={productToAdd} onChange={(e) => addEditProduct(e.target.value)} placeholder="Add product...">
                    <option value="">Add product...</option>
                    {editProducts.map((p: any) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <Plus className="h-4 w-4 text-slate-400" />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={t('sales.discount')}>
                <Input
                  type="number"
                  min="0"
                  value={editForm.discount}
                  onChange={(e) => setEditForm({ ...editForm, discount: e.target.value })}
                />
              </Field>
              <Field label={t('sales.amount_paid')}>
                <Input
                  type="number"
                  min="0"
                  value={editForm.amountPaid}
                  onChange={(e) => setEditForm({ ...editForm, amountPaid: e.target.value })}
                />
              </Field>
            </div>
          </div>
        )}
      </Modal>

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
