import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { UNITS } from '@benixms/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner } from '../components/ui';

const emptyForm = {
  name: '',
  sku: '',
  barcode: '',
  unit: 'pcs',
  categoryName: '',
  purchasePrice: '0',
  sellingPrice: '0',
  minStockLevel: '0',
  expiryDate: '',
  batchNumber: '',
  aliases: '',
};

export function Inventory() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const currency = business?.currency ?? 'RWF';
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [adjusting, setAdjusting] = useState<{ id: string; name: string; unit: string } | null>(null);
  const [adjust, setAdjust] = useState({ quantityDelta: '', reason: 'ADJUSTMENT', note: '' });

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
  const [transferring, setTransferring] = useState<{ id: string; name: string; unit: string } | null>(null);
  const [transfer, setTransfer] = useState({ fromBranchId: '', toBranchId: '', quantity: '' });

  const createMut = useMutation({
    mutationFn: () =>
      api.createProduct(businessId!, {
        name: form.name,
        sku: form.sku || undefined,
        barcode: form.barcode || undefined,
        unit: form.unit,
        purchasePrice: Number(form.purchasePrice),
        sellingPrice: Number(form.sellingPrice),
        minStockLevel: Number(form.minStockLevel),
        expiryDate: form.expiryDate || undefined,
        batchNumber: form.batchNumber || undefined,
        categoryName: form.categoryName || undefined,
        aliases: form.aliases ? form.aliases.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
      }),
    onSuccess: () => {
      setOpen(false);
      setForm(emptyForm);
      void queryClient.invalidateQueries({ queryKey: ['products'] });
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
            <Button onClick={() => { setError(''); setOpen(true); }}>
              <Plus className="h-4 w-4" /> {t('inventory.add_product')}
            </Button>
          </>
        }
      />
      {error && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}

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
                      {p.sku || p.barcode || ''} {p.unit}
                    </p>
                  </td>
                  <td>{p.category?.name ?? '—'}</td>
                  <td className="text-right">
                    {Number(p.quantityOnHand)} {p.unit}
                  </td>
                  <td className="text-right">{money(Number(p.purchasePrice))}</td>
                  <td className="text-right">{money(Number(p.sellingPrice))}</td>
                  <td>
                    <Badge tone={p.stockLevel === 'out' ? 'red' : p.stockLevel === 'low' ? 'yellow' : 'green'}>
                      {p.stockLevel === 'out' ? t('inventory.out_of_stock') : p.stockLevel === 'low' ? t('inventory.low_stock') : 'OK'}
                    </Badge>
                  </td>
                  <td className="text-right">
                    <div className="flex justify-end gap-1">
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
        onClose={() => setOpen(false)}
        title={t('inventory.add_product')}
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button loading={createMut.isPending} onClick={() => createMut.mutate()} disabled={!form.name}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t('inventory.product_name')}>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
          </div>
          <Field label={t('inventory.category')}>
            <Input value={form.categoryName} onChange={(e) => setForm({ ...form, categoryName: e.target.value })} placeholder="e.g. Food" />
          </Field>
          <Field label={t('inventory.unit')}>
            <Select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
              {UNITS.map((u) => (
                <option key={u.value} value={u.value}>{u.label}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('inventory.purchase_price')}>
            <Input type="number" min="0" value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} />
          </Field>
          <Field label={t('inventory.selling_price')}>
            <Input type="number" min="0" value={form.sellingPrice} onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })} />
          </Field>
          <Field label={t('inventory.min_stock')}>
            <Input type="number" min="0" value={form.minStockLevel} onChange={(e) => setForm({ ...form, minStockLevel: e.target.value })} />
          </Field>
          <Field label={t('inventory.sku')}>
            <Input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
          </Field>
          <Field label={t('inventory.barcode')}>
            <Input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} />
          </Field>
          <Field label={t('inventory.expiry_date')}>
            <Input type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Field label={t('inventory.aliases')} hint="Comma-separated, e.g. Umuceri, Rice">
              <Input value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} />
            </Field>
          </div>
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
    </div>
  );
}
