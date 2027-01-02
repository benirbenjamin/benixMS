import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { PAYMENT_METHODS } from '@benixms/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatDate, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner } from '../components/ui';
import { QuickProductModal } from '../components/QuickProductModal';

interface Line {
  productId: string;
  quantity: string;
  unitCost: string;
  costStatus: 'confirmed' | 'estimated' | 'unknown';
  unit: string;
}

export function Purchases() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const currency = business?.currency ?? 'RWF';
  const [open, setOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [reference, setReference] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [amountPaid, setAmountPaid] = useState('');
  const [extraCosts, setExtraCosts] = useState('0');
  const [transportCost, setTransportCost] = useState('0');
  const [lines, setLines] = useState<Line[]>([]);
  const [pick, setPick] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [quickProductOpen, setQuickProductOpen] = useState(false);
  const [quickSupplierOpen, setQuickSupplierOpen] = useState(false);
  const [supplierForm, setSupplierForm] = useState({ name: '', phone: '', email: '', address: '' });
  const [supplierError, setSupplierError] = useState('');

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

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p: any) =>
      [p.name, p.sku, p.barcode, ...(p.aliases ?? []).map((a: any) => a.alias ?? a)]
        .filter(Boolean)
        .some((value: string) => String(value).toLowerCase().includes(q)),
    );
  }, [products, productSearch]);

  function addProductLine(product: any) {
    if (!product?.id) return;
    const costKnown = product.costStatus === 'confirmed' || product.costStatus === 'estimated';
    const costStatus: Line['costStatus'] = costKnown ? product.costStatus : 'unknown';
    setLines((prev) => [
      ...prev,
      {
        productId: product.id,
        quantity: '1',
        unitCost: costKnown ? String(Number(product.purchasePrice ?? 0)) : '',
        costStatus,
        unit: product.unit ?? 'pcs',
      },
    ]);
  }

  function addLine() {
    const product = products.find((p: any) => p.id === pick);
    if (!product) return;
    addProductLine(product);
    setPick('');
    setProductSearch('');
  }

  const createSupplierMut = useMutation({
    mutationFn: () =>
      api.createSupplier(businessId!, {
        name: supplierForm.name.trim(),
        phone: supplierForm.phone.trim() || undefined,
        email: supplierForm.email.trim() || undefined,
        address: supplierForm.address.trim() || undefined,
      }),
    onSuccess: (supplier: any) => {
      setSupplierId(supplier.id);
      setQuickSupplierOpen(false);
      setSupplierError('');
      setSupplierForm({ name: '', phone: '', email: '', address: '' });
      void qc.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (err) => setSupplierError(apiErrorMessage(err)),
  });

  function updateLine(index: number, patch: Partial<Line>) {
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  const saveMut = useMutation({
    mutationFn: () =>
      api.createPurchase(businessId!, {
        supplierId: supplierId || null,
        reference: reference || undefined,
        purchaseDate: purchaseDate || undefined,
        paymentMethod,
        amountPaid: amountPaid !== '' ? Number(amountPaid) : undefined,
        extraCosts: Number(extraCosts || 0),
        transportCost: Number(transportCost || 0),
        note: note || undefined,
        items: lines.map((l) => ({
          productId: l.productId,
          quantity: Number(l.quantity),
          unitCost: l.costStatus === 'unknown' ? 0 : Number(l.unitCost || 0),
          costStatus: l.costStatus,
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
      setNote('');
      setPurchaseDate(new Date().toISOString().slice(0, 10));
      void qc.invalidateQueries();
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  const total = lines.reduce((a, l) => a + Number(l.quantity || 0) * (l.costStatus === 'unknown' ? 0 : Number(l.unitCost || 0)), 0) + Number(extraCosts || 0) + Number(transportCost || 0);
  const selectedProduct = products.find((p: any) => p.id === pick);
  const hasUnknownStockLine = lines.some((l) => {
    const product = products.find((p: any) => p.id === l.productId);
    return product && product.stockStatus !== 'known' && product.stockStatus !== 'out_of_stock';
  });

  return (
    <div>
      <PageHeader
        title={t('purchases.history')}
        actions={
          <Button onClick={() => { setError(''); setOpen(true); }}>
            <Plus className="h-4 w-4" /> Receive stock / {t('purchases.new_purchase')}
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
        title={t('purchases.receive_stock')}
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
          <p className="text-xs text-slate-500">{t('purchases.receive_stock_hint')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('purchases.supplier')}>
              <div className="flex gap-1">
                <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="min-w-0 flex-1">
                  <option value="">—</option>
                  {suppliers.map((s: any) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </Select>
                <Button
                  type="button"
                  variant="secondary"
                  className="px-2 py-1"
                  title="Quick add supplier"
                  onClick={() => {
                    setSupplierError('');
                    setQuickSupplierOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </Field>
            <Field label="Purchase date">
              <Input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
            </Field>
            <Field label={t('purchases.reference')}>
              <Input value={reference} onChange={(e) => setReference(e.target.value)} />
            </Field>
            <Field label="Note">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note" />
            </Field>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder={t('purchases.search_products')}
            />
            <div className="flex gap-2">
              <Select value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Select product</option>
                {filteredProducts.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.unit}) — {p.stockStatus === 'known' || p.stockStatus === 'out_of_stock'
                      ? `stock ${Number(p.quantityOnHand)}`
                      : 'stock unknown'}
                  </option>
                ))}
              </Select>
              <Button variant="secondary" onClick={addLine} disabled={!pick}>
                <Plus className="h-4 w-4" />
              </Button>
              <Button
                variant="secondary"
                onClick={() => setQuickProductOpen(true)}
                title="Quick add product"
              >
                <Plus className="h-4 w-4" /> New
              </Button>
            </div>
          </div>
          {selectedProduct && selectedProduct.stockStatus !== 'known' && selectedProduct.stockStatus !== 'out_of_stock' && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
              {selectedProduct.name}: {t('purchases.previous_stock_unknown')}
            </p>
          )}
          {selectedProduct && selectedProduct.stockStatus === 'out_of_stock' && (
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {selectedProduct.name} is confirmed out of stock (previous quantity 0). The new quantity will become the confirmed stock.
            </p>
          )}

          {lines.length > 0 && (
            <div className="space-y-2">
              {lines.map((l, idx) => {
                const product = products.find((p: any) => p.id === l.productId);
                const unknownCost = l.costStatus === 'unknown';
                return (
                  <div key={idx} className="rounded-lg border border-slate-200 p-2 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{product?.name}</span>
                      <span className="text-xs text-slate-400">{l.unit}</span>
                      <button className="text-red-500" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <Field label="Quantity received">
                        <Input
                          type="number"
                          min="0.001"
                          step="any"
                          value={l.quantity}
                          onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                          className="py-1"
                        />
                      </Field>
                      <Field label={`Unit cost (${currency} per ${l.unit})`}>
                        <Input
                          type="number"
                          min="0"
                          step="any"
                          value={unknownCost ? '' : l.unitCost}
                          disabled={unknownCost}
                          placeholder={unknownCost ? 'Unknown' : '0'}
                          onChange={(e) => updateLine(idx, { unitCost: e.target.value })}
                          className="py-1"
                        />
                      </Field>
                      <Field label="Cost status">
                        <Select
                          value={l.costStatus}
                          onChange={(e) =>
                            updateLine(idx, {
                              costStatus: e.target.value as Line['costStatus'],
                              unitCost: e.target.value === 'unknown' ? '' : l.unitCost,
                            })
                          }
                          className="py-1"
                        >
                          <option value="confirmed">Confirmed cost</option>
                          <option value="estimated">Estimated cost</option>
                          <option value="unknown">Unknown cost</option>
                        </Select>
                      </Field>
                    </div>
                    {product && product.stockStatus !== 'known' && product.stockStatus !== 'out_of_stock' && (
                      <p className="mt-1 text-[11px] text-amber-600">
                        Previous stock unknown — receiving {l.quantity || 0} {l.unit} does not confirm total available stock.
                      </p>
                    )}
                    {unknownCost && (
                      <p className="mt-1 text-[11px] text-amber-600">
                        {t('purchases.cost_status_unknown_note')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {hasUnknownStockLine && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
              Some products have unknown stock. The quantity received will be tracked, but total available stock will stay unknown until a physical count is recorded.
            </p>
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

      <QuickProductModal
        open={quickProductOpen}
        initialName={productSearch.trim()}
        onClose={() => setQuickProductOpen(false)}
        onCreated={(product) => {
          addProductLine(product);
          void qc.invalidateQueries({ queryKey: ['products'] });
        }}
      />

      <Modal
        open={quickSupplierOpen}
        onClose={() => setQuickSupplierOpen(false)}
        title={t('purchases.quick_add_supplier')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setQuickSupplierOpen(false)}>{t('common.cancel')}</Button>
            <Button
              loading={createSupplierMut.isPending}
              onClick={() => createSupplierMut.mutate()}
              disabled={!supplierForm.name.trim()}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <ErrorText>{supplierError}</ErrorText>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field label={`${t('common.name')} *`}>
                <Input autoFocus value={supplierForm.name} onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })} />
              </Field>
            </div>
            <Field label={t('customers.phone')}>
              <Input value={supplierForm.phone} onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })} />
            </Field>
            <Field label={t('common.email')}>
              <Input type="email" value={supplierForm.email} onChange={(e) => setSupplierForm({ ...supplierForm, email: e.target.value })} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Address">
                <Input value={supplierForm.address} onChange={(e) => setSupplierForm({ ...supplierForm, address: e.target.value })} />
              </Field>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
