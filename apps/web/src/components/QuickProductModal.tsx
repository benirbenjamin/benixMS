import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UNITS } from '@benixms/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Button, Combobox, ErrorText, Field, Input, Modal, Select } from './ui';

export interface QuickProductForm {
  name: string;
  categoryName: string;
  unit: string;
  sellingPrice: string;
  purchasePrice: string;
  stockStatus: 'not_counted' | 'known' | 'out_of_stock';
  quantityOnHand: string;
  costStatus: 'confirmed' | 'estimated';
}

const initialForm: QuickProductForm = {
  name: '',
  categoryName: '',
  unit: 'pcs',
  sellingPrice: '',
  purchasePrice: '',
  stockStatus: 'not_counted',
  quantityOnHand: '',
  costStatus: 'confirmed',
};

/**
 * Small product wizard used inside Point of Sale and Purchases so a user can
 * create a product on the spot without leaving what they were doing.
 */
export function QuickProductModal({
  open,
  onClose,
  onCreated,
  initialName = '',
}: {
  open: boolean;
  onClose: () => void;
  onCreated?: (product: any) => void;
  initialName?: string;
}) {
  const { businessId } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form, setForm] = useState<QuickProductForm>({ ...initialForm, name: initialName });
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setForm({ ...initialForm, name: initialName });
      setError('');
    }
  }, [open, initialName]);

  const { data: categories = [] } = useQuery({
    queryKey: ['categories', businessId],
    queryFn: () => api.listCategories(businessId!),
    enabled: Boolean(businessId && open),
  });
  const { data: products = [] } = useQuery({
    queryKey: ['products', businessId, 'quick-cats'],
    queryFn: () => api.listProducts(businessId!),
    enabled: Boolean(businessId && open),
  });

  const categoryOptions = Array.from(
    new Set([
      ...(categories as any[]).map((c) => String(c.name)),
      ...(products as any[]).map((p) => p.category?.name).filter(Boolean),
    ]),
  ).sort((a, b) => a.localeCompare(b));

  const createMut = useMutation({
    mutationFn: () => {
      const hasCost = form.purchasePrice.trim() !== '';
      return api.createProduct(businessId!, {
        name: form.name.trim(),
        categoryName: form.categoryName.trim() || undefined,
        unit: form.unit.trim() || 'pcs',
        sellingPrice: Number(form.sellingPrice || 0),
        ...(hasCost
          ? { purchasePrice: Number(form.purchasePrice), costStatus: form.costStatus }
          : { costStatus: 'unknown' }),
        stockStatus: form.stockStatus,
        ...(form.stockStatus === 'known'
          ? { quantityOnHand: Number(form.quantityOnHand || 0) }
          : {}),
      });
    },
    onSuccess: (product: any) => {
      setForm({ ...initialForm });
      setError('');
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['categories'] });
      onCreated?.(product);
      onClose();
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  return (
    <Modal
      open={open}
      onClose={() => {
        setError('');
        onClose();
      }}
      title={initialName ? `Quick add “${initialName}”` : 'Quick add product'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button
            loading={createMut.isPending}
            onClick={() => createMut.mutate()}
            disabled={!form.name.trim()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorText>{error}</ErrorText>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`${t('inventory.product_name')} *`}>
            <Input
              autoFocus
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Product name"
            />
          </Field>
          <Field label={t('inventory.category')} hint="Type a new category to create it automatically.">
            <Combobox
              value={form.categoryName}
              onChange={(value) => setForm({ ...form, categoryName: value })}
              options={categoryOptions}
              placeholder="e.g. Food or drinks"
            />
          </Field>
          <Field label={t('inventory.unit')}>
            <Input
              list="quick-product-units"
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
              placeholder="pcs, kg, bottle, sack…"
            />
            <datalist id="quick-product-units">
              {UNITS.map((u) => (
                <option key={u.value} value={u.value}>{u.label}</option>
              ))}
            </datalist>
          </Field>
          <Field label={`${t('inventory.selling_price')} *`}>
            <Input
              type="number"
              min="0"
              step="any"
              value={form.sellingPrice}
              onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })}
              placeholder="0"
            />
          </Field>
          <Field label={`${t('inventory.purchase_price')} (${t('common.optional')})`} hint="Leave blank if you do not know the cost yet.">
            <Input
              type="number"
              min="0"
              step="any"
              value={form.purchasePrice}
              onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })}
              placeholder="Leave blank if unknown"
            />
          </Field>
          {form.purchasePrice.trim() !== '' && (
            <Field label="Cost reliability">
              <Select
                value={form.costStatus}
                onChange={(e) => setForm({ ...form, costStatus: e.target.value as 'confirmed' | 'estimated' })}
              >
                <option value="confirmed">Confirmed — I paid this</option>
                <option value="estimated">Estimated — approximately</option>
              </Select>
            </Field>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Current stock" hint="Unknown stock is never treated as zero, so you can still sell this product.">
            <Select
              value={form.stockStatus}
              onChange={(e) => setForm({ ...form, stockStatus: e.target.value as QuickProductForm['stockStatus'] })}
            >
              <option value="not_counted">I don't know how much remains</option>
              <option value="known">I know my current quantity</option>
              <option value="out_of_stock">Finished / out of stock (0)</option>
            </Select>
          </Field>
          {form.stockStatus === 'known' && (
            <Field label={`Quantity (${form.unit || 'unit'})`}>
              <Input
                type="number"
                min="0"
                step="any"
                value={form.quantityOnHand}
                onChange={(e) => setForm({ ...form, quantityOnHand: e.target.value })}
                placeholder="0"
              />
            </Field>
          )}
        </div>
      </div>
    </Modal>
  );
}
