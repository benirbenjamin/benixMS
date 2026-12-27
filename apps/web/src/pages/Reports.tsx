import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, Mail } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { BreakdownPie } from '../components/Charts';
import { Button, Card, EmptyState, PageHeader, Select, Spinner, StatCard } from '../components/ui';

const PERIODS = ['today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'this_year'];

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function Reports() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const currency = business?.currency ?? 'RWF';
  const [period, setPeriod] = useState('this_month');
  const [message, setMessage] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['report', businessId, period],
    queryFn: () => api.report(businessId!, { period }),
    enabled: Boolean(businessId),
  });

  const money = (n: number) => formatMoney(n, currency);

  async function exportPdf() {
    const blob = await api.reportPdf(businessId!, { period });
    saveBlob(blob, `report-${period}.pdf`);
  }
  async function exportExcel() {
    const blob = await api.reportExcel(businessId!, { period });
    saveBlob(blob, `report-${period}.xlsx`);
  }
  async function emailReport() {
    try {
      await api.emailReport(businessId!, { period });
      setMessage('Report email queued');
    } catch (err) {
      setMessage(apiErrorMessage(err));
    }
  }

  return (
    <div>
      <PageHeader
        title={t('reports.title')}
        actions={
          <>
            <Select value={period} onChange={(e) => setPeriod(e.target.value)} className="w-auto">
              {PERIODS.map((p) => (
                <option key={p} value={p}>{t(`common.${p}`)}</option>
              ))}
            </Select>
            <Button variant="secondary" onClick={() => void exportPdf()}><Download className="h-4 w-4" /> PDF</Button>
            <Button variant="secondary" onClick={() => void exportExcel()}><FileSpreadsheet className="h-4 w-4" /> Excel</Button>
            <Button variant="secondary" onClick={() => void emailReport()}><Mail className="h-4 w-4" /> {t('reports.email_report')}</Button>
          </>
        }
      />
      {message && <p className="mb-3 rounded-lg bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800">{message}</p>}

      {isLoading || !data ? (
        <div className="flex justify-center py-20"><Spinner className="h-6 w-6" /></div>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label={t('reports.revenue')} value={money(data.revenue)} tone="blue" />
            <StatCard label={t('reports.cogs')} value={money(data.cogs)} tone="slate" />
            <StatCard label={t('reports.gross_profit')} value={money(data.grossProfit)} tone="green" />
            <StatCard label={t('reports.net_profit')} value={money(data.netProfit)} hint={`${t('reports.operating_expenses')}: ${money(data.expenses)}`} tone={data.netProfit >= 0 ? 'green' : 'red'} />
            <StatCard label="Money received" value={money(data.cashReceived)} tone="blue" />
            <StatCard label={t('reports.total_purchases')} value={money(data.purchases.total)} tone="slate" />
            <StatCard label={t('reports.customer_debts')} value={money(data.customerDebts)} tone="amber" />
            <StatCard label={t('reports.supplier_debts')} value={money(data.supplierDebts)} tone="amber" />
          </div>

          {data.previous && (
            <Card className="mb-4">
              <h2 className="mb-2 text-sm font-semibold">{t('dashboard.compare')}</h2>
              <div className="grid gap-3 text-sm sm:grid-cols-3">
                <p>Revenue: <strong>{money(data.previous.revenue)}</strong> → <strong>{money(data.revenue)}</strong></p>
                <p>Gross profit: <strong>{money(data.previous.grossProfit)}</strong> → <strong>{money(data.grossProfit)}</strong></p>
                <p>Net profit: <strong>{money(data.previous.netProfit)}</strong> → <strong>{money(data.netProfit)}</strong></p>
              </div>
            </Card>
          )}

          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <Card>
              <h2 className="mb-2 text-sm font-semibold">{t('reports.best_selling')}</h2>
              {data.bestSelling.length === 0 ? (
                <EmptyState title={t('common.no_data')} />
              ) : (
                <table className="table">
                  <thead>
                    <tr><th>Product</th><th className="text-right">Qty</th><th className="text-right">Revenue</th><th className="text-right">Profit</th></tr>
                  </thead>
                  <tbody>
                    {data.bestSelling.map((p: any) => (
                      <tr key={p.productId}>
                        <td>{p.name}</td>
                        <td className="text-right">{p.quantity} {p.unit}</td>
                        <td className="text-right">{money(p.revenue)}</td>
                        <td className="text-right">{money(p.profit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
            <Card>
              <h2 className="mb-2 text-sm font-semibold">{t('reports.payment_breakdown')}</h2>
              {data.paymentBreakdown.length === 0 ? (
                <EmptyState title={t('common.no_data')} />
              ) : (
                <BreakdownPie data={data.paymentBreakdown} nameKey="method" valueKey="amount" />
              )}
            </Card>
          </div>

          <Card>
            <h2 className="mb-2 text-sm font-semibold">{t('reports.slow_moving')}</h2>
            {data.slowMoving.length === 0 ? (
              <EmptyState title={t('common.no_data')} />
            ) : (
              <table className="table">
                <thead>
                  <tr><th>Product</th><th className="text-right">Stock</th><th className="text-right">Stock value</th></tr>
                </thead>
                <tbody>
                  {data.slowMoving.slice(0, 10).map((p: any) => (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td className="text-right">{p.quantityOnHand} {p.unit}</td>
                      <td className="text-right">{money(p.stockValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
