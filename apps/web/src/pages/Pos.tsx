import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Barcode, Download, Plus, Search, Trash2 } from 'lucide-react';
import { PAYMENT_METHODS, UNITS } from '@benixms/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Button, Card, EmptyState, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner } from '../components/ui';

interface CartUnit {
  unit: string;
  factor: number;
  price: number;
}

interface CartLine {
  productId: string;
  name: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  discount: number;
  stock: number;
  stockKnown: boolean;
  costStatus: 'confirmed' | 'estimated' | 'unknown';
  units: CartUnit[];
}

export function Pos() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const currency = business?.currency ?? 'RWF';
  const [search, setSearch] = useState('');
  const [barcode, setBarcode] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [amountPaid, setAmountPaid] = useState('');
  const [discount, setDiscount] = useState('');
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<any | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickError, setQuickError] = useState('');
  const [quickForm, setQuickForm] = useState({
    name: '',
    unit: 'pcs',
    sellingPrice: '',
    purchasePrice: '',
    costStatus: 'unknown' as 'confirmed' | 'estimated' | 'unknown',
    stockStatus: 'not_counted' as 'known' | 'not_counted' | 'out_of_stock',
    quantityOnHand: '',
  });

  const { data: products = [], isLoading } = useQuery({
    queryKey: ['products', businessId, search],
    queryFn: () => api.listProducts(businessId!, { search }),
    enabled: Boolean(businessId),
  });
  const { data: customers = [] } = useQuery({
    queryKey: ['customers', businessId],
    queryFn: () => api.listCustomers(businessId!),
    enabled: Boolean(businessId),
  });

  const subtotal = useMemo(() => cart.reduce((a, l) => a + Math.max(0, l.unitPrice * l.quantity - l.discount), 0), [cart]);
  const total = Math.max(0, subtotal - Number(discount || 0));

  function addProduct(p: any) {
    setError('');
    setCart((prev) => {
      const existing = prev.find((l) => l.productId === p.id);
      if (existing) {
        return prev.map((l) => (l.productId === p.id ? { ...l, quantity: l.quantity + 1 } : l));
      }
      const basePrice = Number(p.sellingPrice);
      const unitMap = new Map<string, CartUnit>();
      unitMap.set(p.unit ?? 'pcs', { unit: p.unit ?? 'pcs', factor: 1, price: basePrice });
      for (const c of p.conversions ?? []) {
        const factor = Number(c.factor);
        if (c.fromUnit && factor > 0) {
          unitMap.set(c.fromUnit, { unit: c.fromUnit, factor, price: basePrice * factor });
        }
      }
      const stockKnown = p.stockStatus === 'known' || p.stockStatus === 'out_of_stock';
      const costStatus: CartLine['costStatus'] =
        p.costStatus === 'confirmed' || p.costStatus === 'estimated' ? p.costStatus : 'unknown';
      return [
        ...prev,
        {
          productId: p.id,
          name: p.name,
          unit: p.unit,
          unitPrice: basePrice,
          quantity: 1,
          discount: 0,
          stock: stockKnown ? Number(p.quantityOnHand) : 0,
          stockKnown,
          costStatus,
          units: Array.from(unitMap.values()),
        },
      ];
    });
  }

  const quickCreateMut = useMutation({
    mutationFn: () => {
      const hasCost = quickForm.costStatus !== 'unknown' && quickForm.purchasePrice !== '';
      return api.createProduct(businessId!, {
        name: quickForm.name.trim(),
        unit: quickForm.unit,
        sellingPrice: Number(quickForm.sellingPrice || 0),
        ...(hasCost ? { purchasePrice: Number(quickForm.purchasePrice) } : {}),
        costStatus: quickForm.costStatus,
        stockStatus: quickForm.stockStatus,
        ...(quickForm.stockStatus === 'known'
          ? { quantityOnHand: Number(quickForm.quantityOnHand || 0) }
          : {}),
      });
    },
    onSuccess: (product: any) => {
      setQuickOpen(false);
      setQuickError('');
      setQuickForm({
        name: '',
        unit: 'pcs',
        sellingPrice: '',
        purchasePrice: '',
        costStatus: 'unknown',
        stockStatus: 'not_counted',
        quantityOnHand: '',
      });
      addProduct(product);
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err) => setQuickError(apiErrorMessage(err)),
  });

  function updateLine(productId: string, patch: Partial<CartLine>) {
    setCart((prev) => prev.map((l) => (l.productId === productId ? { ...l, ...patch } : l)));
  }

  async function addByBarcode() {
    if (!barcode.trim() || !businessId) return;
    try {
      const found = await api.listProducts(businessId, { barcode: barcode.trim() });
      if (found.length > 0) {
        addProduct(found[0]);
        setBarcode('');
      } else {
        setError(`No product with barcode ${barcode}`);
      }
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }

  const saleMut = useMutation({
    mutationFn: () =>
      api.createSale(businessId!, {
        customerId: customerId || null,
        items: cart.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          unit: l.unit,
          unitPrice: l.unitPrice,
          discount: l.discount,
        })),
        discount: Number(discount || 0),
        paymentMethod,
        amountPaid:
          paymentMethod === 'CREDIT'
            ? Number(amountPaid || 0)
            : amountPaid !== ''
              ? Number(amountPaid)
              : undefined,
      }),
    onSuccess: (sale: any) => {
      setReceipt(sale);
      setCart([]);
      setDiscount('');
      setAmountPaid('');
      setCustomerId('');
      void queryClient.invalidateQueries();
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  async function openInvoice(saleId: string) {
    const blob = await api.download(`/api/businesses/${businessId}/sales/${saleId}/invoice.pdf`);
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
  }

  async function emailInvoice(saleId: string) {
    try {
      await api.emailInvoice(businessId!, saleId);
      setError('');
      alert(t('sales.invoice_sent'));
    } catch (err) {
      alert(apiErrorMessage(err));
    }
  }

  return (
    <div>
      <PageHeader title={t('sales.pos')} subtitle={t('sales.new_sale')} />
      {error && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card className="mb-3">
            <div className="flex flex-wrap gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('common.search')} className="pl-9" />
              </div>
              <div className="relative min-w-[180px]">
                <Barcode className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void addByBarcode()}
                  placeholder={t('inventory.barcode')}
                  className="pl-9"
                />
              </div>
            </div>
          </Card>

          <Card>
            {isLoading ? (
              <div className="flex justify-center py-8"><Spinner className="h-5 w-5" /></div>
            ) : products.length === 0 ? (
              <div className="py-4 text-center">
                {search.trim().length > 1 ? (
                  <>
                    <p className="mb-2 text-sm text-slate-500">No product matches “{search.trim()}”.</p>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setQuickError('');
                        setQuickForm((f) => ({ ...f, name: search.trim() }));
                        setQuickOpen(true);
                      }}
                    >
                      <Plus className="h-4 w-4" /> Register this product
                    </Button>
                  </>
                ) : (
                  <EmptyState title={t('inventory.no_products')} />
                )}
              </div>
            ) : (
              <div className="grid max-h-[60vh] gap-2 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3">
                {products.map((p: any) => {
                  const stockKnown = p.stockStatus === 'known' || p.stockStatus === 'out_of_stock';
                  return (
                  <button
                    key={p.id}
                    onClick={() => addProduct(p)}
                    className="rounded-lg border border-slate-200 p-3 text-left transition hover:border-brand-400 hover:bg-brand-50/50 dark:border-slate-800 dark:hover:bg-slate-800"
                  >
                    <p className="truncate text-sm font-medium">{p.name}</p>
                    <p className="text-xs text-slate-400">
                      {stockKnown ? `${Number(p.quantityOnHand)} ${p.unit} in stock` : 'stock unknown — not counted'}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-brand-600 dark:text-brand-400">
                      {formatMoney(Number(p.sellingPrice), currency)} / {p.unit}
                    </p>
                    {(p.conversions ?? []).map((c: any) => (
                      <p key={c.id ?? c.fromUnit} className="text-[11px] text-slate-400">
                        1 {c.fromUnit} = {Number(c.factor)} {p.unit} ·{' '}
                        {formatMoney(Number(p.sellingPrice) * Number(c.factor), currency)}
                      </p>
                    ))}
                    {p.costStatus !== 'confirmed' && (
                      <p className="mt-1 text-[11px] text-amber-600">
                        {p.costStatus === 'estimated' ? 'estimated cost' : 'cost unknown'}
                      </p>
                    )}
                  </button>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        <div>
          <Card>
            <h2 className="mb-3 text-sm font-semibold">{t('sales.cart')}</h2>
            {cart.length === 0 ? (
              <EmptyState title={t('sales.empty_cart')} />
            ) : (
              <div className="space-y-2">
                {cart.map((l) => (
                  <div key={l.productId} className="rounded-lg border border-slate-200 p-2 dark:border-slate-800">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{l.name}</p>
                        <p className="text-xs text-slate-400">
                          {l.stockKnown
                            ? `stock: ${l.stock} ${l.units[0]?.unit ?? l.unit}`
                            : 'stock: unknown (not counted)'}
                        </p>
                        {l.costStatus !== 'confirmed' && (
                          <p className="text-[11px] text-amber-600">
                            {l.costStatus === 'estimated' ? 'estimated cost — profit is not confirmed' : 'purchase cost unknown — profit not determined'}
                          </p>
                        )}
                        {l.units.length > 1 && (
                          <div className="mt-1 w-40 max-w-full">
                            <Select
                              value={l.unit}
                              className="py-0.5 text-xs"
                              onChange={(e) => {
                                const selected = l.units.find((u) => u.unit === e.target.value);
                                if (selected) updateLine(l.productId, { unit: selected.unit, unitPrice: selected.price });
                              }}
                            >
                              {l.units.map((u) => (
                                <option key={u.unit} value={u.unit}>
                                  {u.unit} (1 = {u.factor} {l.units[0]?.unit})
                                </option>
                              ))}
                            </Select>
                          </div>
                        )}
                      </div>
                      <button className="text-red-500" onClick={() => setCart((prev) => prev.filter((x) => x.productId !== l.productId))}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1">
                      <Input
                        type="number"
                        min="0.001"
                        step="any"
                        value={l.quantity}
                        onChange={(e) => updateLine(l.productId, { quantity: Math.max(0, Number(e.target.value)) })}
                        className="py-1 text-xs"
                        aria-label="quantity"
                      />
                      <Input
                        type="number"
                        min="0"
                        step="any"
                        value={l.unitPrice}
                        onChange={(e) => updateLine(l.productId, { unitPrice: Number(e.target.value) })}
                        className="py-1 text-xs"
                        aria-label="unit price"
                      />
                      <Input
                        type="number"
                        min="0"
                        value={l.discount}
                        onChange={(e) => updateLine(l.productId, { discount: Number(e.target.value) })}
                        className="py-1 text-xs"
                        aria-label="discount"
                      />
                    </div>
                  </div>
                ))}

                <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <div className="flex justify-between text-sm">
                    <span>Subtotal</span>
                    <span>{formatMoney(subtotal, currency)}</span>
                  </div>
                  <Field label={t('sales.discount')}>
                    <Input type="number" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
                  </Field>
                  <div className="flex justify-between text-base font-bold">
                    <span>{t('common.total')}</span>
                    <span>{formatMoney(total, currency)}</span>
                  </div>
                  <Field label={t('sales.select_customer')}>
                    <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                      <option value="">{t('sales.walk_in_customer')}</option>
                      {customers.map((c: any) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t('sales.payment_method')}>
                    <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                      {PAYMENT_METHODS.filter((m) => m !== 'SPLIT').map((m) => (
                        <option key={m} value={m}>{m.replace('_', ' ')}</option>
                      ))}
                    </Select>
                  </Field>
                  {(paymentMethod === 'CREDIT' || paymentMethod === 'CASH') && (
                    <Field label={t('sales.amount_paid')}>
                      <Input type="number" min="0" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} placeholder={paymentMethod === 'CREDIT' ? '0' : String(total)} />
                    </Field>
                  )}
                  <Button className="w-full" loading={saleMut.isPending} onClick={() => saleMut.mutate()} disabled={cart.length === 0}>
                    <Plus className="h-4 w-4" /> {t('sales.complete_sale')}
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>

      <Modal
        open={Boolean(receipt)}
        onClose={() => setReceipt(null)}
        title={t('sales.sale_recorded')}
        footer={<Button onClick={() => setReceipt(null)}>{t('common.close')}</Button>}
      >
        {receipt && (() => {
          const confirmedRevenue = Number(receipt.confirmedRevenue ?? 0);
          const estimatedRevenue = Number(receipt.estimatedRevenue ?? 0);
          const unknownCostRevenue = Number(receipt.unknownCostRevenue ?? 0);
          const hasUnknown = unknownCostRevenue > 0 || receipt.costStatus === 'unknown';
          const isEstimated = receipt.costStatus === 'estimated' || estimatedRevenue > 0;
          return (
            <div className="space-y-2 text-sm">
              <p><strong>Invoice:</strong> {receipt.number}</p>
              <p><strong>{t('common.total')} (revenue):</strong> {formatMoney(Number(receipt.total), currency)}</p>
              {confirmedRevenue > 0 && (
                <>
                  <p><strong>Cost of goods sold (confirmed):</strong> {formatMoney(Number(receipt.confirmedCogs ?? 0), currency)}</p>
                  <p><strong>Confirmed gross profit:</strong> {formatMoney(Number(receipt.confirmedGrossProfit ?? 0), currency)}</p>
                </>
              )}
              {estimatedRevenue > 0 && (
                <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  <p><strong>Estimated gross profit (not confirmed):</strong> {formatMoney(Number(receipt.estimatedGrossProfit ?? 0), currency)}</p>
                  <p className="text-xs">Based on estimated purchase costs. Enter the real cost to confirm profit.</p>
                </div>
              )}
              {hasUnknown && (
                <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  <p><strong>Cost of goods sold:</strong> Unknown</p>
                  <p><strong>Gross profit:</strong> Not yet determined</p>
                  {unknownCostRevenue > 0 && (
                    <p className="text-xs">Revenue recorded with unknown cost: {formatMoney(unknownCostRevenue, currency)}</p>
                  )}
                  <p className="text-xs">
                    Your sale has been recorded, but the purchase cost is unknown. We cannot calculate your confirmed profit yet.
                  </p>
                </div>
              )}
              {!hasUnknown && confirmedRevenue === 0 && estimatedRevenue === 0 && (
                <p><strong>{t('reports.gross_profit')}:</strong> {formatMoney(Number(receipt.grossProfit), currency)}</p>
              )}
              <p><strong>{t('sales.amount_paid')}:</strong> {formatMoney(Number(receipt.amountPaid), currency)}</p>
              {Number(receipt.balanceDue) > 0 && (
                <p className="text-amber-600"><strong>Balance due:</strong> {formatMoney(Number(receipt.balanceDue), currency)}</p>
              )}
              {(hasUnknown || isEstimated) && (
                <p className="text-xs text-amber-600">Profit completeness: {hasUnknown ? 'Incomplete' : 'Estimated'}</p>
              )}
              <div className="flex gap-2 pt-2">
                <Button variant="secondary" onClick={() => void openInvoice(receipt.id)}>
                  <Download className="h-4 w-4" /> {t('sales.invoice')} PDF
                </Button>
                {receipt.customer?.email && (
                  <Button variant="secondary" onClick={() => void emailInvoice(receipt.id)}>
                    {t('sales.email_invoice')}
                  </Button>
                )}
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        title="Quick register product"
        footer={
          <>
            <Button variant="secondary" onClick={() => setQuickOpen(false)}>{t('common.cancel')}</Button>
            <Button
              loading={quickCreateMut.isPending}
              onClick={() => quickCreateMut.mutate()}
              disabled={
                !quickForm.name.trim() ||
                (quickForm.stockStatus === 'known' && quickForm.quantityOnHand === '')
              }
            >
              Save &amp; add to sale
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <ErrorText>{quickError}</ErrorText>
          <p className="text-xs text-slate-500">
            Register only what you know now. You can add the purchase cost or count stock later — unknown values are never treated as zero.
          </p>
          <Field label={t('inventory.product_name')}>
            <Input
              value={quickForm.name}
              onChange={(e) => setQuickForm({ ...quickForm, name: e.target.value })}
              placeholder="Product name"
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('inventory.unit')}>
              <Select value={quickForm.unit} onChange={(e) => setQuickForm({ ...quickForm, unit: e.target.value })}>
                {UNITS.map((u) => (
                  <option key={u.value} value={u.value}>{u.label}</option>
                ))}
              </Select>
            </Field>
            <Field label={`${t('inventory.selling_price')} (per ${quickForm.unit})`}>
              <Input
                type="number"
                min="0"
                step="any"
                value={quickForm.sellingPrice}
                onChange={(e) => setQuickForm({ ...quickForm, sellingPrice: e.target.value })}
                placeholder="0"
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Purchase cost status">
              <Select
                value={quickForm.costStatus}
                onChange={(e) =>
                  setQuickForm({
                    ...quickForm,
                    costStatus: e.target.value as any,
                    purchasePrice: e.target.value === 'unknown' ? '' : quickForm.purchasePrice,
                  })
                }
              >
                <option value="unknown">Unknown — I don't know the cost yet</option>
                <option value="confirmed">Confirmed — I know the actual cost</option>
                <option value="estimated">Estimated — approximately what I paid</option>
              </Select>
            </Field>
            <Field label={`Purchase cost (per ${quickForm.unit})`} hint={quickForm.costStatus === 'unknown' ? 'Unknown cost is never treated as zero.' : undefined}>
              <Input
                type="number"
                min="0"
                step="any"
                disabled={quickForm.costStatus === 'unknown'}
                value={quickForm.purchasePrice}
                placeholder={quickForm.costStatus === 'unknown' ? 'Unknown' : '0'}
                onChange={(e) => setQuickForm({ ...quickForm, purchasePrice: e.target.value })}
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Current stock status">
              <Select
                value={quickForm.stockStatus}
                onChange={(e) => setQuickForm({ ...quickForm, stockStatus: e.target.value as any })}
              >
                <option value="not_counted">I don't know my remaining stock</option>
                <option value="known">I know my current stock</option>
                <option value="out_of_stock">The product is out of stock (confirmed 0)</option>
              </Select>
            </Field>
            {quickForm.stockStatus === 'known' && (
              <Field label={`Confirmed quantity (${quickForm.unit})`}>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={quickForm.quantityOnHand}
                  onChange={(e) => setQuickForm({ ...quickForm, quantityOnHand: e.target.value })}
                  placeholder="0"
                />
              </Field>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
