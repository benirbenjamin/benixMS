import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { EXPENSE_CATEGORIES } from '@benixms/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatDate, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Button, Card, EmptyState, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner } from '../components/ui';

export function Expenses() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const currency = business?.currency ?? 'RWF';
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ category: 'other', description: '', amount: '', method: 'CASH', date: '' });
  const [error, setError] = useState('');

  const { data: expenses = [], isLoading } = useQuery({
    queryKey: ['expenses', businessId],
    queryFn: () => api.listExpenses(businessId!),
    enabled: Boolean(businessId),
  });

  const createMut = useMutation({
    mutationFn: () =>
      api.createExpense(businessId!, {
        category: form.category,
        description: form.description,
        amount: Number(form.amount),
        method: form.method,
        date: form.date || undefined,
      }),
    onSuccess: () => {
      setOpen(false);
      setForm({ category: 'other', description: '', amount: '', method: 'CASH', date: '' });
      void qc.invalidateQueries();
    },
    onError: (e) => setError(apiErrorMessage(e)),
  });

  return (
    <div>
      <PageHeader
        title={t('expenses.title')}
        actions={
          <Button onClick={() => { setError(''); setOpen(true); }}>
            <Plus className="h-4 w-4" /> {t('expenses.add_expense')}
          </Button>
        }
      />
      {error && !open && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}
      <Card className="overflow-x-auto">
        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner className="h-5 w-5" /></div>
        ) : expenses.length === 0 ? (
          <EmptyState title={t('common.no_data')} />
        ) : (
          <table className="table min-w-[560px]">
            <thead>
              <tr>
                <th>{t('common.date')}</th>
                <th>{t('expenses.category')}</th>
                <th>{t('expenses.description')}</th>
                <th>{t('sales.payment_method')}</th>
                <th className="text-right">{t('common.amount')}</th>
              </tr>
            </thead>
            <tbody>
              {expenses.map((e: any) => (
                <tr key={e.id}>
                  <td>{formatDate(e.date)}</td>
                  <td>{e.category}</td>
                  <td>{e.description}</td>
                  <td>{e.method}</td>
                  <td className="text-right font-medium">{formatMoney(Number(e.amount), currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('expenses.add_expense')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button loading={createMut.isPending} onClick={() => createMut.mutate()} disabled={!form.description || !form.amount}>{t('common.save')}</Button>
          </>
        }
      >
        <div className="space-y-3">
          <ErrorText>{error}</ErrorText>
          <Field label={t('expenses.category')}>
            <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('expenses.description')}>
            <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('common.amount')}>
              <Input type="number" min="0" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </Field>
            <Field label={t('sales.payment_method')}>
              <Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                <option value="CASH">CASH</option>
                <option value="MOBILE_MONEY">MOBILE_MONEY</option>
                <option value="BANK">BANK</option>
              </Select>
            </Field>
          </div>
          <Field label={`${t('common.date')} (${t('common.optional')})`}>
            <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
