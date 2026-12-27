import { useQuery } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';

export function Debts() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const currency = business?.currency ?? 'RWF';
  const { data, isLoading } = useQuery({
    queryKey: ['debts', businessId],
    queryFn: () => api.debts(businessId!),
    enabled: Boolean(businessId),
  });

  async function remind(customerId: string) {
    try {
      await api.sendDebtReminder(businessId!, { customerId });
      alert('Reminder queued');
    } catch (err) {
      alert(apiErrorMessage(err));
    }
  }

  if (isLoading || !data) {
    return <div className="flex justify-center py-20"><Spinner className="h-6 w-6" /></div>;
  }

  return (
    <div>
      <PageHeader title={t('nav.debts')} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="overflow-x-auto">
          <h2 className="mb-3 text-sm font-semibold">{t('customers.debts')}</h2>
          {data.customerDebts.length === 0 ? (
            <EmptyState title={t('common.no_data')} />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>{t('common.name')}</th>
                  <th className="text-right">{t('customers.outstanding_balance')}</th>
                  <th>{t('common.status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.customerDebts.map((c: any) => (
                  <tr key={c.id}>
                    <td>
                      <p className="font-medium">{c.name}</p>
                      {c.daysOverdue > 0 && <p className="text-xs text-red-500">{c.daysOverdue} days overdue</p>}
                    </td>
                    <td className="text-right">{formatMoney(c.outstandingBalance, currency)}</td>
                    <td>{c.overdue ? <Badge tone="red">{t('customers.overdue')}</Badge> : <Badge tone="yellow">Open</Badge>}</td>
                    <td className="text-right">
                      {c.email && (
                        <Button variant="ghost" className="px-2 py-1" onClick={() => void remind(c.id)} title="Send reminder">
                          <Mail className="h-4 w-4" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-x-auto">
          <h2 className="mb-3 text-sm font-semibold">{t('reports.supplier_debts')}</h2>
          {data.supplierBalances.length === 0 ? (
            <EmptyState title={t('common.no_data')} />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>{t('common.name')}</th>
                  <th className="text-right">{t('suppliers.amount_owed')}</th>
                </tr>
              </thead>
              <tbody>
                {data.supplierBalances.map((s: any) => (
                  <tr key={s.id}>
                    <td className="font-medium">{s.name}</td>
                    <td className="text-right">{formatMoney(s.balance, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}
