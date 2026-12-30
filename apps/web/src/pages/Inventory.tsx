import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Search } from 'lucide-react';
import { UNITS } from '@benixms/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, Combobox, EmptyState, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner } from '../components/ui';

const REGISTRATION_STEPS = [
  'Product identity',
  'Product unit',
  'Purchase cost',
  'Selling price',
  'Current stock status',
] as const;

type PackageUnitForm = { unit: string; factor: string };

const emptyForm = {
  name: '',
  brandName: '',
  description: '',
  sku: '',
  barcode: '',
  unit: 'pcs',
  categoryName: '',
  purchasePrice: '',
  costStatus: 'unknown' as 'confirmed' | 'estimated' | 'unknown',
  sellingPrice: '0',
  minStockLevel: '0',
  stockStatus: 'known' as 'not_counted' | 'partially_counted' | 'known' | 'out_of_stock',
  quantityOnHand: '0',
  expiryDate: '',
  batchNumber: '',
  aliases: '',
  conversions: [] as PackageUnitForm[],
};

export function Inventory() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const currency = business?.currency ?? 'RWF';
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [adjusting, setAdjusting] = useState<{ id: string; name: string; unit: string } | null>(null);
  const [adjust, setAdjust] = useState({ quantityDelta: '', reason: 'ADJUSTMENT', note: '' });
  const [stockProduct, setStockProduct] = useState<any | null>(null);
  const [stockForm, setStockForm] = useState({ stockStatus: 'known', quantity: '', reason: 'COUNT_CORRECTION', note: '' });
  const [costProduct, setCostProduct] = useState<any | null>(null);
  const [costForm, setCostForm] = useState({ purchaseItemId: '', unitCost: '', costStatus: 'confirmed', recalculateSales: true, note: '' });
  const [formStep, setFormStep] = useState(1);
  const [searchParams] = useSearchParams();
  const focusProductId = searchParams.get('product');
  const [profitProduct, setProfitProduct] = useState<any | null>(null);
  const [profitPeriod, setProfitPeriod] = useState('this_month');
  const [profitFrom, setProfitFrom] = useState(() => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  });
  const [profitTo, setProfitTo] = useState(() => new Date().toISOString().slice(0, 10));

  const { data: products = [], isLoading } = useQuery({
    queryKey: ['products', businessId, search],
    queryFn: () => api.listProducts(businessId!, { search }),
    enabled: Boolean(businessId),
  });
  const { data: branches = [] } = useQuery({
    queryKey: ['branches', businessId],
    queryFn: () => api.listBranches(businessId!),
    enabled: Boolean(businessId),
  });
  const { data: incomplete } = useQuery({
    queryKey: ['incomplete-records', businessId],
    queryFn: () => api.incompleteRecords(businessId!),
    enabled: Boolean(businessId),
  });
  const profitRangeReady = profitPeriod !== 'custom' || Boolean(profitFrom && profitTo);
  const { data: profitData, isLoading: profitLoading } = useQuery({
    queryKey: ['product-profit', businessId, profitProduct?.id, profitPeriod, profitFrom, profitTo],
    queryFn: () =>
      api.productProfitAnalytics(businessId!, profitProduct!.id, {
        period: profitPeriod,
        ...(profitPeriod === 'custom' ? { from: profitFrom, to: profitTo } : {}),
      }),
    enabled: Boolean(businessId && profitProduct && profitRangeReady),
  });
  const { data: categories = [] } = useQuery({
    queryKey: ['categories', businessId],
    queryFn: () => api.listCategories(businessId!),
    enabled: Boolean(businessId),
  });
  const categoryNames = Array.from(
    new Set([
      ...categories.map((c: any) => String(c.name)),
      ...products.map((p: any) => p.category?.name).filter(Boolean),
    ]),
  ).sort((a, b) => a.localeCompare(b));
  const [transferring, setTransferring] = useState<{ id: string; name: string; unit: string } | null>(null);
  const [transfer, setTransfer] = useState({ fromBranchId: '', toBranchId: '', quantity: '' });

  useEffect(() => {
    if (!focusProductId || products.length === 0 || open || editing) return;
    const product = products.find((p: any) => p.id === focusProductId);
    if (product) openEdit(product);
  }, [focusProductId, products]);

  function openAdd() {
    setError('');
    setEditing(null);
    setForm(emptyForm);
    setFormStep(1);
    setOpen(true);
  }

  function openStock(p: any) {
    setError('');
    setStockProduct(p);
    setStockForm({
      stockStatus: p.stockStatus === 'out_of_stock' ? 'out_of_stock' : 'known',
      quantity: String(Number(p.quantityOnHand ?? 0)),
      reason: 'COUNT_CORRECTION',
      note: '',
    });
  }

  function openCost(p: any) {
    setError('');
    setCostProduct(p);
    setCostForm({
      purchaseItemId: '',
      unitCost: p.costStatus === 'unknown' ? '' : String(Number(p.purchasePrice)),
      costStatus: p.costStatus === 'unknown' ? 'confirmed' : p.costStatus,
      recalculateSales: true,
      note: '',
    });
  }

  function openEdit(p: any) {
    setError('');
    setEditing(p);
    setForm({
      name: p.name ?? '',
      brandName: p.brand?.name ?? '',
      description: p.description ?? '',
      sku: p.sku ?? '',
      barcode: p.barcode ?? '',
      unit: p.unit ?? 'pcs',
      categoryName: p.category?.name ?? '',
      purchasePrice: p.costStatus === 'unknown' ? '' : String(p.purchasePrice ?? 0),
      costStatus: p.costStatus === 'confirmed' || p.costStatus === 'estimated' ? p.costStatus : 'unknown',
      sellingPrice: String(p.sellingPrice ?? 0),
      minStockLevel: String(p.minStockLevel ?? 0),
      stockStatus: p.stockStatus ?? 'known',
      quantityOnHand: String(p.quantityOnHand ?? 0),
      expiryDate: p.expiryDate ? String(p.expiryDate).slice(0, 10) : '',
      batchNumber: p.batchNumber ?? '',
      aliases: (p.aliases ?? []).map((a: any) => a.alias ?? a).join(', '),
      conversions: (p.conversions ?? [])
        .filter((c: any) => c.fromUnit && Number(c.factor) > 0 && c.fromUnit !== p.unit)
        .map((c: any) => ({ unit: c.fromUnit, factor: String(Number(c.factor)) })),
    });
    setFormStep(1);
    setOpen(true);
  }

  const saveMut = useMutation({
    mutationFn: () => {
      const hasCost = form.costStatus !== 'unknown' && form.purchasePrice !== '';
      const payload = {
        name: form.name,
        brandName: form.brandName.trim() || undefined,
        description: form.description.trim() || undefined,
        sku: form.sku || undefined,
        barcode: form.barcode || undefined,
        unit: form.unit,
        purchasePrice: hasCost ? Number(form.purchasePrice) : undefined,
        costStatus: form.costStatus,
        sellingPrice: Number(form.sellingPrice),
        minStockLevel: Number(form.minStockLevel),
        expiryDate: form.expiryDate || undefined,
        batchNumber: form.batchNumber || undefined,
        categoryName: form.categoryName.trim() || undefined,
        aliases: form.aliases ? form.aliases.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
        conversions: form.conversions
          .filter((c) => c.unit.trim() && Number(c.factor) > 0)
          .map((c) => ({ fromUnit: c.unit.trim(), toUnit: form.unit, factor: Number(c.factor) })),
        ...(editing
          ? {}
          : {
              stockStatus: form.stockStatus,
              quantityOnHand:
                form.stockStatus === 'not_counted' ? undefined : Number(form.quantityOnHand || 0),
            }),
      };
      return editing
        ? api.updateProduct(businessId!, editing.id, payload)
        : api.createProduct(businessId!, payload);
    },
    onSuccess: () => {
      setOpen(false);
      setEditing(null);
      setForm(emptyForm);
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['categories'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['report'] });
      void queryClient.invalidateQueries({ queryKey: ['incomplete-records'] });
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  const stockMut = useMutation({
    mutationFn: () =>
      api.updateProductStockStatus(businessId!, stockProduct.id, {
        stockStatus: stockForm.stockStatus,
        quantity: stockForm.stockStatus === 'known' ? Number(stockForm.quantity) : undefined,
        reason: stockForm.reason || undefined,
        note: stockForm.note || undefined,
      }),
    onSuccess: () => {
      setStockProduct(null);
      void queryClient.invalidateQueries();
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  const { data: costAnalytics, isLoading: costLoading } = useQuery({
    queryKey: ['product-costs', businessId, costProduct?.id],
    queryFn: () => api.productPurchaseCosts(businessId!, costProduct!.id),
    enabled: Boolean(businessId && costProduct),
  });

  const costMut = useMutation({
    mutationFn: () =>
      api.correctProductCost(businessId!, costProduct.id, {
        unitCost: Number(costForm.unitCost),
        costStatus: costForm.costStatus,
        purchaseItemId: costForm.purchaseItemId || undefined,
        recalculateSales: costForm.recalculateSales,
        note: costForm.note || undefined,
      }),
    onSuccess: () => {
      setCostProduct(null);
      setError('');
      void queryClient.invalidateQueries();
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  const adjustMut = useMutation({
    mutationFn: () =>
      api.adjustStock(businessId!, {
        productId: adjusting!.id,
        quantityDelta: Number(adjust.quantityDelta),
        reason: adjust.reason,
        note: adjust.note || undefined,
      }),
    onSuccess: () => {
      setAdjusting(null);
      setAdjust({ quantityDelta: '', reason: 'ADJUSTMENT', note: '' });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  const transferMut = useMutation({
    mutationFn: () =>
      api.transferStock(businessId!, {
        productId: transferring!.id,
        fromBranchId: transfer.fromBranchId,
        toBranchId: transfer.toBranchId,
        quantity: Number(transfer.quantity),
      }),
    onSuccess: () => {
      setTransferring(null);
      setTransfer({ fromBranchId: '', toBranchId: '', quantity: '' });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.deleteProduct(businessId!, id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['products'] }),
    onError: (err) => setError(apiErrorMessage(err)),
  });

  const money = (n: number) => formatMoney(n, currency);

  return (
    <div>
      <PageHeader
        title={t('inventory.title')}
        actions={
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('common.search')}
                className="pl-9"
              />
            </div>
            <Button onClick={openAdd}>
              <Plus className="h-4 w-4" /> {t('inventory.add_product')}
            </Button>
          </>
        }
      />
      {error && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}

      {incomplete && ((incomplete.products ?? []).length > 0 || (incomplete.unknownCostSales ?? []).length > 0) && (
        <Card className="mb-4 border border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/20">
          <h2 className="mb-1 text-sm font-semibold text-amber-800 dark:text-amber-200">Records needing attention</h2>
          <p className="mb-3 text-xs text-amber-700 dark:text-amber-300">
            Count products with unknown stock, enter missing purchase costs, and review sales with unknown costs so profit becomes complete.
          </p>
          {(incomplete.products ?? []).length > 0 && (
            <div className="mb-2 space-y-1">
              {(incomplete.products ?? []).slice(0, 6).map((p: any) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/70 px-3 py-2 text-xs dark:bg-slate-900/40">
                  <span className="font-medium">{p.name}</span>
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge tone="yellow">
                      {p.stockStatus === 'known' || p.stockStatus === 'out_of_stock'
                        ? `${Number(p.quantityOnHand)} ${p.unit}`
                        : p.stockStatus.replace('_', ' ')}
                    </Badge>
                    <Badge tone="yellow">{p.costStatus} cost</Badge>
                    {p.stockStatus !== 'known' && p.stockStatus !== 'out_of_stock' && (
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openStock(p)}>
                        Count stock
                      </Button>
                    )}
                    {p.costStatus !== 'confirmed' && (
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openCost(p)}>
                        Enter cost
                      </Button>
                    )}
                  </span>
                </div>
              ))}
              {(incomplete.products ?? []).length > 6 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  +{(incomplete.products ?? []).length - 6} more product(s) with incomplete records.
                </p>
              )}
            </div>
          )}
          {(incomplete.unknownCostSales ?? []).length > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              {(incomplete.unknownCostSales ?? []).length} sale(s) have unknown cost basis. Open the Cost dialog for the product or use the Reports page to review them.
            </p>
          )}
        </Card>
      )}

      <Card className="overflow-x-auto">
        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner className="h-5 w-5" /></div>
        ) : products.length === 0 ? (
          <EmptyState title={t('inventory.no_products')} />
        ) : (
          <table className="table min-w-[720px]">
            <thead>
              <tr>
                <th>{t('inventory.product_name')}</th>
                <th>{t('inventory.category')}</th>
                <th className="text-right">{t('inventory.stock')}</th>
                <th className="text-right">{t('inventory.purchase_price')}</th>
                <th className="text-right">{t('inventory.selling_price')}</th>
                <th>{t('common.status')}</th>
                <th className="text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p: any) => (
                <tr key={p.id}>
                  <td>
                    <p className="font-medium">{p.name}</p>
                    <p className="text-xs text-slate-400">
                      {[p.brand?.name, p.category?.name].filter(Boolean).join(' · ')} {p.sku || p.barcode || ''} {p.unit}
                    </p>
                    {(p.conversions ?? []).map((c: any) => {
                      const factor = Number(c.factor);
                      const pkgSell = Number(p.sellingPrice) * factor;
                      const costKnown = p.costStatus === 'confirmed' || p.costStatus === 'estimated';
                      return (
                        <p key={c.id ?? c.fromUnit} className="text-[11px] text-brand-600 dark:text-brand-400">
                          1 {c.fromUnit} = {factor} {c.toUnit ?? p.unit} · {money(pkgSell)}
                          {costKnown ? ` · profit ${money((Number(p.sellingPrice) - Number(p.weightedAvgCost)) * factor)}` : ' · cost unknown'}
                        </p>
                      );
                    })}
                  </td>
                  <td>{p.category?.name ?? '—'}</td>
                  <td className="text-right">
                    {p.stockStatus === 'known' || p.stockStatus === 'out_of_stock' ? (
                      <span>
                        {Number(p.quantityOnHand)} {p.unit}
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-amber-600">
                        {p.stockStatus === 'partially_counted' ? `${Number(p.quantityOnHand)} received` : 'Unknown'}
                        <br />
                        <span className="text-[11px]">stock not counted</span>
                      </span>
                    )}
                  </td>
                  <td className="text-right">
                    {p.costStatus === 'unknown' ? (
                      <span className="text-xs font-medium text-amber-600">Cost unknown</span>
                    ) : (
                      <>
                        <span>{money(Number(p.costStatus === 'confirmed' ? p.weightedAvgCost : p.weightedAvgCost))}</span>
                        <div className="text-[11px] text-slate-400">
                          {p.costStatus === 'estimated' ? 'Estimated avg' : 'Weighted avg'} · latest {money(Number(p.purchasePrice))}
                        </div>
                      </>
                    )}
                  </td>
                  <td className="text-right">
                    {money(Number(p.sellingPrice))}
                    <div className="text-[11px] text-slate-400">per {p.unit}</div>
                  </td>
                  <td>
                    {p.stockStatus === 'known' || p.stockStatus === 'out_of_stock' ? (
                      <Badge tone={p.stockStatus === 'out_of_stock' || p.stockLevel === 'out' ? 'red' : p.stockLevel === 'low' ? 'yellow' : 'green'}>
                        {p.stockStatus === 'out_of_stock' ? 'Out of stock' : p.stockLevel === 'low' ? 'Low stock' : 'Known'}
                      </Badge>
                    ) : (
                      <Badge tone="yellow">{p.stockStatus === 'partially_counted' ? 'Partially counted' : 'Not counted'}</Badge>
                    )}
                    {p.costStatus === 'estimated' && <Badge tone="yellow">Estimated cost</Badge>}
                    {p.costStatus === 'unknown' && <Badge tone="yellow">Cost unknown</Badge>}
                  </td>
                  <td className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openEdit(p)} title={t('common.edit')}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setProfitProduct(p)}>
                        Profit
                      </Button>
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openStock(p)}>
                        Stock
                      </Button>
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => openCost(p)}>
                        Cost
                      </Button>
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => { setError(''); setAdjusting({ id: p.id, name: p.name, unit: p.unit }); }}>
                        {t('inventory.adjust_stock')}
                      </Button>
                      <Button
                        variant="ghost"
                        className="px-2 py-1 text-xs"
                        onClick={() => {
                          setError('');
                          setTransfer({
                            fromBranchId: branches[0]?.id ?? '',
                            toBranchId: branches[1]?.id ?? '',
                            quantity: '',
                          });
                          setTransferring({ id: p.id, name: p.name, unit: p.unit });
                        }}
                      >
                        {t('inventory.transfer_stock')}
                      </Button>
                      <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" onClick={() => { if (confirm(`Delete ${p.name}?`)) deleteMut.mutate(p.id); }}>
                        {t('common.delete')}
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
        title={editing ? `${t('common.edit')} — ${editing.name}` : t('inventory.add_product')}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => { setOpen(false); setEditing(null); }}>{t('common.cancel')}</Button>
            {formStep > 1 && (
              <Button variant="secondary" onClick={() => setFormStep((s) => Math.max(1, s - 1))}>
                Back
              </Button>
            )}
            {formStep < 5 ? (
              <Button
                onClick={() => setFormStep((s) => Math.min(5, s + 1))}
                disabled={formStep === 1 && !form.name.trim()}
              >
                Next
              </Button>
            ) : (
              <Button loading={saveMut.isPending} onClick={() => saveMut.mutate()} disabled={!form.name}>
                {editing ? t('common.save') : 'Save product'}
              </Button>
            )}
          </>
        }
      >
        <div className="mb-4">
          <div className="mb-2 flex flex-wrap items-center gap-1 text-[11px]">
            {REGISTRATION_STEPS.map((label, index) => {
              const step = index + 1;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    if (editing || form.name.trim() || step === 1) setFormStep(step);
                  }}
                  className={`rounded-full px-2.5 py-1 font-medium ${
                    step === formStep
                      ? 'bg-brand-600 text-white'
                      : step < formStep
                        ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {step}. {label}
                </button>
              );
            })}
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="h-full bg-brand-600 transition-all" style={{ width: `${(formStep / 5) * 100}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-slate-400">Step {formStep} of 5 — only the essentials are required; you can skip what you don't know.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <ErrorText>{error}</ErrorText>
          </div>

          {formStep === 1 && (
            <>
              <div className="sm:col-span-2">
                <Field label={t('inventory.product_name')}>
                  <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Start typing the product name…" />
                </Field>
                {!editing && form.name.trim().length > 1 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {products
                      .filter((p: any) => p.name.toLowerCase().includes(form.name.trim().toLowerCase()) && p.name.toLowerCase() !== form.name.trim().toLowerCase())
                      .slice(0, 5)
                      .map((p: any) => (
                        <button
                          key={p.id}
                          type="button"
                          className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-brand-50 hover:text-brand-700 dark:bg-slate-800 dark:text-slate-300"
                          onClick={() => openEdit(p)}
                        >
                          Existing: {p.name}
                        </button>
                      ))}
                  </div>
                )}
              </div>
              <Field label="Brand (optional)">
                <Input value={form.brandName} onChange={(e) => setForm({ ...form, brandName: e.target.value })} />
              </Field>
              <Field label={t('inventory.category')}>
                <Combobox
                  value={form.categoryName}
                  onChange={(value) => setForm({ ...form, categoryName: value })}
                  options={categoryNames}
                  placeholder="e.g. Food"
                />
              </Field>
              <Field label="Size / variation / description">
                <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="e.g. 25 kg sack, 500 ml bottle" />
              </Field>
              <Field label={t('inventory.sku')}>
                <Input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
              </Field>
              <Field label={t('inventory.barcode')}>
                <Input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} />
              </Field>
              <div className="sm:col-span-2">
                <Field label={t('inventory.aliases')} hint="Comma-separated local names, e.g. Umuceri, Rice">
                  <Input value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} />
                </Field>
              </div>
            </>
          )}

          {formStep === 2 && (
            <>
              <Field label={t('inventory.unit')} hint="Other custom units can be typed into the field.">
                <Input
                  list="benix-units"
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  placeholder="pcs, kg, bottle, sack…"
                />
                <datalist id="benix-units">
                  {UNITS.map((u) => (
                    <option key={u.value} value={u.value}>{u.label}</option>
                  ))}
                </datalist>
              </Field>
              <Field label={t('inventory.min_stock')}>
                <Input type="number" min="0" value={form.minStockLevel} onChange={(e) => setForm({ ...form, minStockLevel: e.target.value })} />
              </Field>
              <Field label={t('inventory.expiry_date')}>
                <Input type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} />
              </Field>
              <div className="sm:col-span-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-800/50">
                Different units are never converted unless you define a package/bulk conversion in step 4.
              </div>
            </>
          )}

          {formStep === 3 && (
            <>
              <Field label="Purchase cost status">
                <Select
                  value={form.costStatus}
                  onChange={(e) => setForm({ ...form, costStatus: e.target.value as any })}
                >
                  <option value="unknown">Unknown — I don't know the cost yet</option>
                  <option value="confirmed">Confirmed — I know the actual cost</option>
                  <option value="estimated">Estimated — approximately what I paid</option>
                </Select>
              </Field>
              <Field
                label={`${t('inventory.purchase_price')} (per ${form.unit || 'unit'})`}
                hint={form.costStatus === 'unknown' ? 'You can skip this. Unknown cost is never treated as zero.' : undefined}
              >
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={form.purchasePrice}
                  disabled={form.costStatus === 'unknown'}
                  placeholder={form.costStatus === 'unknown' ? 'Unknown' : '0'}
                  onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })}
                />
              </Field>
              <div className="sm:col-span-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-800/50">
                Later purchases can have different prices; every purchase batch keeps its own cost.
              </div>
            </>
          )}

          {formStep === 4 && (
            <>
              <Field label={`${t('inventory.selling_price')} (normal, per ${form.unit || 'unit'})`} hint="Actual sale price can be changed for each sale.">
                <Input type="number" min="0" step="any" value={form.sellingPrice} onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })} />
              </Field>
              <div className="sm:col-span-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold">Package / bulk units (optional)</p>
                    <p className="text-[11px] text-slate-400">
                      Define how many base units are in a package (e.g. 1 sack = 25 {form.unit}).
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    className="px-2 py-1 text-xs"
                    onClick={() =>
                      setForm({
                        ...form,
                        conversions: [...form.conversions, { unit: '', factor: '' }],
                      })
                    }
                  >
                    <Plus className="h-3.5 w-3.5" /> Add unit
                  </Button>
                </div>
                {form.conversions.length === 0 && (
                  <p className="text-xs text-slate-400">
                    Example: add “sack” with 25 if your base unit is kg.
                  </p>
                )}
                {form.conversions.map((row, index) => {
                  const factorNum = Number(row.factor || 0);
                  const baseSell = Number(form.sellingPrice || 0);
                  const costKnown = form.costStatus !== 'unknown' && form.purchasePrice !== '';
                  const baseCost = costKnown ? Number(form.purchasePrice || 0) : 0;
                  const packageSell = Math.round(baseSell * factorNum * 100) / 100;
                  const packageCost = Math.round(baseCost * factorNum * 100) / 100;
                  const profit = Math.round((packageSell - packageCost) * 100) / 100;
                  const margin = packageSell > 0 ? (profit / packageSell) * 100 : 0;
                  const unitLabel = row.unit.trim() || 'package';
                  const updateRow = (patch: Partial<PackageUnitForm>) => {
                    const conversions = [...form.conversions];
                    conversions[index] = { ...row, ...patch };
                    setForm({ ...form, conversions });
                  };
                  return (
                    <div key={index} className="mb-2 rounded-lg bg-slate-50 p-2 dark:bg-slate-800/50">
                      <div className="grid gap-2 sm:grid-cols-3">
                        <Field label="Unit name">
                          <Input
                            value={row.unit}
                            placeholder="sack, box, dozen…"
                            onChange={(e) => updateRow({ unit: e.target.value })}
                          />
                        </Field>
                        <Field label={`Quantity in 1 ${row.unit.trim() || 'unit'} (${form.unit})`}>
                          <Input
                            type="number"
                            min="0.000001"
                            step="any"
                            value={row.factor}
                            placeholder={`e.g. 25`}
                            onChange={(e) => updateRow({ factor: e.target.value })}
                          />
                        </Field>
                        <Field label={`Price for whole ${unitLabel}`}>
                          <Input
                            type="number"
                            min="0"
                            step="any"
                            value={factorNum > 0 ? packageSell : ''}
                            placeholder="0"
                            onChange={(e) => {
                              const whole = Number(e.target.value || 0);
                              if (factorNum > 0) {
                                setForm({
                                  ...form,
                                  sellingPrice: String(Math.round((whole / factorNum) * 10000) / 10000),
                                });
                              }
                            }}
                          />
                        </Field>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400">
                          {factorNum > 0
                            ? `1 ${unitLabel} = ${factorNum} ${form.unit} · ${
                                costKnown
                                  ? `Cost: ${formatMoney(packageCost, currency)} · Profit: ${formatMoney(profit, currency)} (${margin.toFixed(1)}%)`
                                  : 'Purchase cost unknown — profit not determined yet'
                              }`
                            : `Enter quantity in 1 ${unitLabel}`}
                        </span>
                        <button
                          type="button"
                          className="text-red-600 hover:underline"
                          onClick={() =>
                            setForm({ ...form, conversions: form.conversions.filter((_, i) => i !== index) })
                          }
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {formStep === 5 && (
            <>
              {!editing ? (
                <>
                  <Field label="Stock status">
                    <Select
                      value={form.stockStatus}
                      onChange={(e) => setForm({ ...form, stockStatus: e.target.value as any })}
                    >
                      <option value="known">I know my current stock</option>
                      <option value="not_counted">I don't know my remaining stock</option>
                      <option value="out_of_stock">The product is out of stock (confirmed 0)</option>
                    </Select>
                  </Field>
                  {form.stockStatus === 'known' && (
                    <Field label={`Confirmed quantity (${form.unit})`}>
                      <Input
                        type="number"
                        min="0"
                        step="any"
                        value={form.quantityOnHand}
                        onChange={(e) => setForm({ ...form, quantityOnHand: e.target.value })}
                      />
                    </Field>
                  )}
                </>
              ) : (
                <div className="sm:col-span-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-800/50">
                  Stock status: <strong>{form.stockStatus}</strong>. Use the <strong>Stock</strong> button in the table to count or change stock (recorded as an adjustment).
                </div>
              )}
              <div className="sm:col-span-2 rounded-lg border border-slate-200 p-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <p className="font-semibold text-slate-700 dark:text-slate-200">Review</p>
                <p className="mt-1">{form.name || 'Unnamed product'} · {form.unit} · sell {formatMoney(Number(form.sellingPrice || 0), currency)}</p>
                <p>
                  Cost: {form.costStatus === 'unknown' || form.purchasePrice === ''
                    ? 'Unknown (profit will not be confirmed until cost is entered)'
                    : `${formatMoney(Number(form.purchasePrice || 0), currency)} (${form.costStatus})`}
                </p>
                <p>
                  Stock: {editing
                    ? form.stockStatus
                    : form.stockStatus === 'known'
                      ? `${form.quantityOnHand || 0} ${form.unit} (confirmed)`
                      : form.stockStatus === 'out_of_stock'
                        ? 'Out of stock (confirmed 0)'
                        : 'Unknown — not counted'}
                </p>
              </div>
            </>
          )}
        </div>
      </Modal>

      <Modal
        open={Boolean(adjusting)}
        onClose={() => setAdjusting(null)}
        title={`${t('inventory.adjust_stock')} — ${adjusting?.name ?? ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdjusting(null)}>{t('common.cancel')}</Button>
            <Button loading={adjustMut.isPending} onClick={() => adjustMut.mutate()} disabled={!adjust.quantityDelta}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label={`${t('common.quantity')} (+/- ${adjusting?.unit ?? ''})`}>
            <Input type="number" value={adjust.quantityDelta} onChange={(e) => setAdjust({ ...adjust, quantityDelta: e.target.value })} placeholder="e.g. -2 or 10" />
          </Field>
          <Field label={t('inventory.adjust_reason')}>
            <Select value={adjust.reason} onChange={(e) => setAdjust({ ...adjust, reason: e.target.value })}>
              <option value="ADJUSTMENT">Adjustment</option>
              <option value="DAMAGED">Damaged</option>
              <option value="EXPIRED">Expired</option>
              <option value="COUNT_CORRECTION">Count correction</option>
              <option value="RETURN_TO_SUPPLIER">Return to supplier</option>
              <option value="OTHER">Other</option>
            </Select>
          </Field>
          <Field label="Note">
            <Input value={adjust.note} onChange={(e) => setAdjust({ ...adjust, note: e.target.value })} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(transferring)}
        onClose={() => setTransferring(null)}
        title={`${t('inventory.transfer_stock')} — ${transferring?.name ?? ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setTransferring(null)}>{t('common.cancel')}</Button>
            <Button
              loading={transferMut.isPending}
              onClick={() => transferMut.mutate()}
              disabled={!transfer.quantity || !transfer.fromBranchId || !transfer.toBranchId}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label={t('inventory.from_branch')}>
            <Select value={transfer.fromBranchId} onChange={(e) => setTransfer({ ...transfer, fromBranchId: e.target.value })}>
              <option value="">—</option>
              {branches.map((b: any) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('inventory.to_branch')}>
            <Select value={transfer.toBranchId} onChange={(e) => setTransfer({ ...transfer, toBranchId: e.target.value })}>
              <option value="">—</option>
              {branches.map((b: any) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </Select>
          </Field>
          <Field label={`${t('common.quantity')} (${transferring?.unit ?? ''})`}>
            <Input type="number" min="0" step="any" value={transfer.quantity} onChange={(e) => setTransfer({ ...transfer, quantity: e.target.value })} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(stockProduct)}
        onClose={() => setStockProduct(null)}
        title={`Stock status / count — ${stockProduct?.name ?? ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setStockProduct(null)}>{t('common.cancel')}</Button>
            <Button
              loading={stockMut.isPending}
              onClick={() => stockMut.mutate()}
              disabled={stockForm.stockStatus === 'known' && stockForm.quantity === ''}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <ErrorText>{error}</ErrorText>
          <Field label="What is the stock status?">
            <Select value={stockForm.stockStatus} onChange={(e) => setStockForm({ ...stockForm, stockStatus: e.target.value })}>
              <option value="known">I counted the stock — quantity is confirmed</option>
              <option value="not_counted">I don't know how much remains</option>
              <option value="out_of_stock">Finished / out of stock (confirmed zero)</option>
              <option value="partially_counted">Partially counted (tracked receipts only)</option>
            </Select>
          </Field>
          {stockForm.stockStatus === 'known' && (
            <Field label={`Confirmed quantity (${stockProduct?.unit ?? ''})`} hint="If this differs from recorded stock, an adjustment movement with a reason is recorded.">
              <Input
                type="number"
                min="0"
                step="any"
                value={stockForm.quantity}
                onChange={(e) => setStockForm({ ...stockForm, quantity: e.target.value })}
              />
            </Field>
          )}
          <Field label="Reason">
            <Select value={stockForm.reason} onChange={(e) => setStockForm({ ...stockForm, reason: e.target.value })}>
              <option value="COUNT_CORRECTION">Physical count correction</option>
              <option value="ADJUSTMENT">General adjustment</option>
              <option value="DAMAGED">Damaged</option>
              <option value="EXPIRED">Expired</option>
              <option value="OTHER">Other</option>
            </Select>
          </Field>
          <Field label="Note">
            <Input value={stockForm.note} onChange={(e) => setStockForm({ ...stockForm, note: e.target.value })} placeholder="Optional note" />
          </Field>
          {stockProduct?.stockStatus === 'out_of_stock' && (
            <p className="text-xs text-slate-500">This product is confirmed out of stock (not unknown).</p>
          )}
        </div>
      </Modal>

      <Modal
        open={Boolean(costProduct)}
        onClose={() => setCostProduct(null)}
        title={`Cost history & correction — ${costProduct?.name ?? ''}`}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setCostProduct(null)}>{t('common.cancel')}</Button>
            <Button
              loading={costMut.isPending}
              onClick={() => costMut.mutate()}
              disabled={costForm.unitCost === ''}
            >
              Save cost correction
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <ErrorText>{error}</ErrorText>
          {costLoading && <Spinner className="h-5 w-5" />}
          {costAnalytics && (
            <div className="space-y-3">
              <div className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800/50">
                <p className="font-medium text-slate-700 dark:text-slate-200">{costAnalytics.insight}</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  <div>Latest: <strong>{costAnalytics.latestCost ?? '—'}</strong></div>
                  <div>Previous: <strong>{costAnalytics.previousCost ?? '—'}</strong></div>
                  <div>Average: <strong>{costAnalytics.averageCost ?? '—'}</strong> {costAnalytics.averageCostStatus !== 'confirmed' && `(${costAnalytics.averageCostStatus})`}</div>
                  <div>Highest: <strong>{costAnalytics.highestCost ?? '—'}</strong></div>
                  <div>Lowest: <strong>{costAnalytics.lowestCost ?? '—'}</strong></div>
                  <div>Total spent: <strong>{formatMoney(costAnalytics.totalMoneySpent, currency)}</strong></div>
                </div>
              </div>
              {(costAnalytics.entries ?? []).length > 0 && (
                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="table text-xs">
                    <thead>
                      <tr><th>Date</th><th>Qty</th><th className="text-right">Unit cost</th><th>Supplier</th><th>Status</th><th /></tr>
                    </thead>
                    <tbody>
                      {(costAnalytics.entries ?? []).map((entry: any, i: number) => (
                        <tr key={entry.purchaseItemId ?? i} className={costForm.purchaseItemId === entry.purchaseItemId ? 'bg-brand-50 dark:bg-brand-900/30' : ''}>
                          <td>{entry.purchaseDate ? new Date(entry.purchaseDate).toLocaleDateString() : '—'}</td>
                          <td>{entry.quantity}</td>
                          <td className="text-right">{formatMoney(entry.cost, currency)}</td>
                          <td>{entry.supplierName ?? '—'}</td>
                          <td>{entry.costStatus}</td>
                          <td className="text-right">
                            {entry.purchaseItemId && (
                              <button
                                type="button"
                                className="text-brand-600 hover:underline"
                                onClick={() => setCostForm({ ...costForm, purchaseItemId: entry.purchaseItemId, unitCost: String(entry.cost) })}
                              >
                                Edit
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Corrected unit cost">
              <Input
                type="number"
                min="0"
                step="any"
                value={costForm.unitCost}
                onChange={(e) => setCostForm({ ...costForm, unitCost: e.target.value })}
              />
            </Field>
            <Field label="Cost status">
              <Select value={costForm.costStatus} onChange={(e) => setCostForm({ ...costForm, costStatus: e.target.value })}>
                <option value="confirmed">Confirmed (from receipt/supplier)</option>
                <option value="estimated">Estimated</option>
                <option value="unknown">Unknown</option>
              </Select>
            </Field>
          </div>
          {costForm.purchaseItemId && (
            <p className="text-xs text-slate-500">Correcting the selected purchase batch. Previous and new cost are recorded in the audit trail.</p>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={costForm.recalculateSales}
              onChange={(e) => setCostForm({ ...costForm, recalculateSales: e.target.checked })}
            />
            Recalculate affected sales that currently have unknown cost
          </label>
          <Field label="Note / source">
            <Input value={costForm.note} onChange={(e) => setCostForm({ ...costForm, note: e.target.value })} placeholder="e.g. Found supplier receipt" />
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(profitProduct)}
        onClose={() => setProfitProduct(null)}
        title={`Profit analytics — ${profitProduct?.name ?? ''}`}
        wide
        footer={<Button variant="secondary" onClick={() => setProfitProduct(null)}>{t('common.close')}</Button>}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Period">
              <Select value={profitPeriod} onChange={(e) => setProfitPeriod(e.target.value)}>
                <option value="today">Today</option>
                <option value="this_week">This week</option>
                <option value="this_month">This month</option>
                <option value="last_month">Last month</option>
                <option value="this_year">This year</option>
                <option value="custom">Custom range</option>
              </Select>
            </Field>
            {profitPeriod === 'custom' && (
              <>
                <Field label="From">
                  <Input type="date" value={profitFrom} onChange={(e) => setProfitFrom(e.target.value)} />
                </Field>
                <Field label="To">
                  <Input type="date" value={profitTo} onChange={(e) => setProfitTo(e.target.value)} />
                </Field>
              </>
            )}
          </div>
          {profitLoading && <Spinner className="h-5 w-5" />}
          {profitData && (
            <>
              {profitData.profitCompleteness !== 'complete' && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  Profit completeness: <strong>{profitData.profitCompleteness}</strong>
                  {profitData.unknownCostSales > 0 && ` — ${profitData.unknownCostSales} sale line(s) have unknown cost`}.
                  Unknown cost is never treated as zero and estimated profit is never shown as confirmed.
                </div>
              )}
              <div className="grid gap-2 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800/50 sm:grid-cols-3">
                <div>Stock status: <strong>{profitData.product.stockStatus}</strong>{' '}
                  ({profitData.product.stockStatus === 'known' || profitData.product.stockStatus === 'out_of_stock'
                    ? `${profitData.product.quantityOnHand} ${profitData.product.unit}`
                    : 'quantity unknown'})
                </div>
                <div>Cost status: <strong>{profitData.product.costStatus}</strong></div>
                <div>Latest purchase: <strong>{profitData.latestPurchaseCost != null ? formatMoney(profitData.latestPurchaseCost, currency) : '—'}</strong></div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
                  <p className="text-slate-400">Quantity sold</p>
                  <p className="text-base font-bold">{profitData.quantitySold} {profitData.product.unit}</p>
                </div>
                <div className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
                  <p className="text-slate-400">Revenue (recorded)</p>
                  <p className="text-base font-bold">{formatMoney(profitData.revenue, currency)}</p>
                </div>
                <div className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
                  <p className="text-slate-400">Confirmed revenue</p>
                  <p className="text-base font-bold">{formatMoney(profitData.confirmedRevenue, currency)}</p>
                </div>
                <div className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
                  <p className="text-slate-400">Unknown-cost revenue</p>
                  <p className="text-base font-bold text-amber-600">{formatMoney(profitData.unknownCostRevenue, currency)}</p>
                </div>
                <div className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
                  <p className="text-slate-400">Confirmed COGS</p>
                  <p className="text-base font-bold">{formatMoney(profitData.confirmedCogs, currency)}</p>
                </div>
                <div className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
                  <p className="text-slate-400">Estimated COGS</p>
                  <p className="text-base font-bold text-amber-600">{formatMoney(profitData.estimatedCogs, currency)}</p>
                </div>
                <div className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
                  <p className="text-slate-400">Confirmed gross profit</p>
                  <p className="text-base font-bold">{formatMoney(profitData.confirmedGrossProfit, currency)}</p>
                </div>
                <div className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800">
                  <p className="text-slate-400">Estimated gross profit</p>
                  <p className="text-base font-bold text-amber-600">{formatMoney(profitData.estimatedGrossProfit, currency)}</p>
                </div>
              </div>
              <div className="grid gap-2 text-xs sm:grid-cols-3">
                <div>Average purchase cost: <strong>{profitData.averagePurchaseCost != null ? formatMoney(profitData.averagePurchaseCost, currency) : '—'}</strong>{' '}
                  {profitData.averagePurchaseCostStatus !== 'confirmed' && `(${profitData.averagePurchaseCostStatus})`}
                </div>
                <div>Previous purchase cost: <strong>{profitData.previousPurchaseCost != null ? formatMoney(profitData.previousPurchaseCost, currency) : '—'}</strong></div>
                <div>Highest / lowest: <strong>{profitData.highestPurchaseCost != null ? formatMoney(profitData.highestPurchaseCost, currency) : '—'}</strong> / <strong>{profitData.lowestPurchaseCost != null ? formatMoney(profitData.lowestPurchaseCost, currency) : '—'}</strong></div>
              </div>
              {profitData.insight && <p className="text-xs text-slate-600 dark:text-slate-300">{profitData.insight}</p>}
              {(profitData.purchasePriceHistory ?? []).length > 0 && (
                <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="table text-xs">
                    <thead>
                      <tr><th>Date</th><th className="text-right">Qty</th><th className="text-right">Unit cost</th><th>Supplier</th><th>Status</th></tr>
                    </thead>
                    <tbody>
                      {(profitData.purchasePriceHistory ?? []).map((entry: any, i: number) => (
                        <tr key={entry.purchaseItemId ?? i}>
                          <td>{entry.purchaseDate ? new Date(entry.purchaseDate).toLocaleDateString() : '—'}</td>
                          <td className="text-right">{entry.quantity}</td>
                          <td className="text-right">{formatMoney(entry.cost, currency)}</td>
                          <td>{entry.supplierName ?? '—'}</td>
                          <td><Badge tone={entry.costStatus === 'confirmed' ? 'green' : 'yellow'}>{entry.costStatus}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
