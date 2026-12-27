import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Barcode, Download, Plus, Search, Trash2 } from 'lucide-react';
import { PAYMENT_METHODS } from '@benixms/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Button, Card, EmptyState, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner } from '../components/ui';

interface CartLine {
  productId: string;
  name: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  discount: number;
  stock: number;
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
      return [
        ...prev,
        {
          productId: p.id,
          name: p.name,
          unit: p.unit,
          unitPrice: Number(p.sellingPrice),
          quantity: 1,
          discount: 0,
          stock: Number(p.quantityOnHand),
        },
      ];
    });
  }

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
              <EmptyState title={t('inventory.no_products')} />
            ) : (
              <div className="grid max-h-[60vh] gap-2 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3">
                {products.map((p: any) => (
                  <button
                    key={p.id}
                    onClick={() => addProduct(p)}
                    className="rounded-lg border border-slate-200 p-3 text-left transition hover:border-brand-400 hover:bg-brand-50/50 dark:border-slate-800 dark:hover:bg-slate-800"
                  >
                    <p className="truncate text-sm font-medium">{p.name}</p>
                    <p className="text-xs text-slate-400">
                      {Number(p.quantityOnHand)} {p.unit} in stock
                    </p>
                    <p className="mt-1 text-sm font-semibold text-brand-600 dark:text-brand-400">
                      {formatMoney(Number(p.sellingPrice), currency)}
                    </p>
                  </button>
                ))}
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
                        <p className="text-xs text-slate-400">stock: {l.stock} {l.unit}</p>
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
        {receipt && (
          <div className="space-y-2 text-sm">
            <p><strong>Invoice:</strong> {receipt.number}</p>
            <p><strong>{t('common.total')}:</strong> {formatMoney(Number(receipt.total), currency)}</p>
            <p><strong>{t('reports.gross_profit')}:</strong> {formatMoney(Number(receipt.grossProfit), currency)}</p>
            <p><strong>{t('sales.amount_paid')}:</strong> {formatMoney(Number(receipt.amountPaid), currency)}</p>
            {Number(receipt.balanceDue) > 0 && (
              <p className="text-amber-600"><strong>Balance due:</strong> {formatMoney(Number(receipt.balanceDue), currency)}</p>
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
        )}
      </Modal>
    </div>
  );
}
