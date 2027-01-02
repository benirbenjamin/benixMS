import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Download, FileSpreadsheet, Mail } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { BreakdownPie } from '../components/Charts';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select, Spinner, StatCard } from '../components/ui';

const PERIODS = ['today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'this_year', 'custom'];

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
  const [customFrom, setCustomFrom] = useState(() => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  });
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [message, setMessage] = useState('');

  const rangeQuery = period === 'custom' ? { from: customFrom, to: customTo } : {};
  const rangeReady = period !== 'custom' || Boolean(customFrom && customTo);

  const { data, isLoading } = useQuery({
    queryKey: ['report', businessId, period, customFrom, customTo],
    queryFn: () => api.report(businessId!, { period, ...rangeQuery }),
    enabled: Boolean(businessId) && rangeReady,
  });
  const { data: incomplete } = useQuery({
    queryKey: ['incomplete-records', businessId],
    queryFn: () => api.incompleteRecords(businessId!),
    enabled: Boolean(businessId),
  });

  const money = (n: number) => formatMoney(n, currency);

  async function exportPdf() {
    const blob = await api.reportPdf(businessId!, { period, ...rangeQuery });
    saveBlob(blob, `report-${period}.pdf`);
  }
  async function exportExcel() {
    const blob = await api.reportExcel(businessId!, { period, ...rangeQuery });
    saveBlob(blob, `report-${period}.xlsx`);
  }
  async function emailReport() {
    try {
      await api.emailReport(businessId!, { period, ...rangeQuery });
      setMessage('Report email queued');
    } catch (err) {
      setMessage(apiErrorMessage(err));
    }
  }

  const incompleteProducts: any[] = incomplete?.products ?? [];
  const unknownCostSales: any[] = incomplete?.unknownCostSales ?? [];
  const hasIncomplete = incompleteProducts.length > 0 || unknownCostSales.length > 0;

  return (
    <div>
      <PageHeader
        title={t('reports.title')}
        actions={
          <>
            <Select value={period} onChange={(e) => setPeriod(e.target.value)} className="w-auto">
              {PERIODS.map((p) => (
                <option key={p} value={p}>{p === 'custom' ? 'Custom range' : t(`common.${p}`)}</option>
              ))}
            </Select>
            {period === 'custom' && (
              <>
                <Input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="w-auto" />
                <Input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="w-auto" />
              </>
            )}
            <Button variant="secondary" onClick={() => void exportPdf()}><Download className="h-4 w-4" /> PDF</Button>
            <Button variant="secondary" onClick={() => void exportExcel()}><FileSpreadsheet className="h-4 w-4" /> Excel</Button>
            <Button variant="secondary" onClick={() => void emailReport()}><Mail className="h-4 w-4" /> {t('reports.email_report')}</Button>
          </>
        }
      />
      {message && <p className="mb-3 rounded-lg bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800">{message}</p>}

      {!rangeReady ? (
        <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800">Choose a start and end date for the custom range.</p>
      ) : isLoading || !data ? (
        <div className="flex justify-center py-20"><Spinner className="h-6 w-6" /></div>
      ) : (
        <>
          {data.profitCompleteness !== 'complete' && (
            <div className="mb-4 flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">
                  {data.profitCompleteness === 'estimated' ? t('reports.profit_estimated_only') : t('reports.profit_incomplete')}
                </p>
                <p className="text-xs">{data.netProfitNote}</p>
                {data.unknownCostSalesCount > 0 && (
                  <p className="text-xs">{data.unknownCostSalesCount} {t('reports.unknown_cost_count')}</p>
                )}
              </div>
            </div>
          )}

          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label={t('reports.revenue_recorded')} value={money(data.revenue)} tone="blue" to="/sales" />
            <StatCard label={t('reports.revenue_confirmed')} value={money(data.confirmedRevenue)} tone="blue" />
            {data.estimatedRevenue > 0 && (
              <StatCard label={t('reports.revenue_estimated')} value={money(data.estimatedRevenue)} hint={t('common.not_confirmed')} tone="amber" />
            )}
            <StatCard
              label={t('reports.revenue_unknown')}
              value={money(data.unknownCostRevenue)}
              hint={data.unknownCostSalesCount > 0 ? `${data.unknownCostSalesCount} sale(s) — profit not determined` : undefined}
              tone="amber"
            />
            <StatCard label={t('reports.confirmed_cogs')} value={money(data.confirmedCogs)} tone="slate" />
            {data.estimatedCogs > 0 && <StatCard label={t('reports.estimated_cogs')} value={money(data.estimatedCogs)} tone="amber" />}
            <StatCard
              label={t('reports.confirmed_gross_profit')}
              value={money(data.confirmedGrossProfit)}
              tone={data.profitCompleteness === 'complete' ? 'green' : 'amber'}
              hint={data.profitCompleteness === 'complete' ? undefined : t('reports.confirmed_only_note')}
            />
            <StatCard label={t('reports.estimated_gross_profit')} value={money(data.estimatedGrossProfit)} hint={t('common.not_confirmed')} tone="amber" />
            <StatCard label={t('reports.operating_expenses')} value={money(data.expenses)} tone="slate" />
            <StatCard
              label={t('reports.confirmed_net_profit')}
              value={money(data.confirmedNetProfit)}
              hint={data.profitCompleteness === 'complete' ? undefined : t('common.incomplete')}
              tone={data.confirmedNetProfit >= 0 ? (data.profitCompleteness === 'complete' ? 'green' : 'amber') : 'red'}
            />
            <StatCard label={t('reports.estimated_net_profit')} value={money(data.estimatedNetProfit)} hint={t('common.not_confirmed')} tone="amber" />
            <StatCard label="Money received" value={money(data.cashReceived)} tone="blue" to="/sales" />
            <StatCard label={t('reports.total_purchases')} value={money(data.purchases.total)} tone="slate" to="/purchases" />
            <StatCard label={t('reports.customer_debts')} value={money(data.customerDebts)} tone="amber" to="/debts" />
            <StatCard label={t('reports.supplier_debts')} value={money(data.supplierDebts)} tone="amber" to="/debts" />
          </div>

          {data.previous && (
            <Card className="mb-4">
              <h2 className="mb-2 text-sm font-semibold">{t('dashboard.compare')}</h2>
              <div className="grid gap-3 text-sm sm:grid-cols-3">
                <p>Revenue: <strong>{money(data.previous.revenue)}</strong> → <strong>{money(data.revenue)}</strong></p>
                <p>Confirmed gross profit: <strong>{money(data.previous.grossProfit)}</strong> → <strong>{money(data.confirmedGrossProfit)}</strong></p>
                <p>Confirmed net profit: <strong>{money(data.previous.netProfit)}</strong> → <strong>{money(data.confirmedNetProfit)}</strong></p>
              </div>
            </Card>
          )}

          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <Card>
              <h2 className="mb-2 text-sm font-semibold">{t('reports.best_selling')}</h2>
              {data.bestSelling.length === 0 ? (
                <EmptyState title={t('common.no_data')} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="table min-w-[680px]">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th className="text-right">Qty</th>
                        <th className="text-right">Revenue</th>
                        <th className="text-right">Confirmed profit</th>
                        <th className="text-right">Estimated profit</th>
                        <th className="text-right">Unknown-cost revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.bestSelling.map((p: any) => (
                        <tr key={p.productId}>
                          <td>
                            <Link to={`/inventory?product=${encodeURIComponent(p.productId)}`} className="font-medium hover:underline">
                              {p.name}
                            </Link>
                            {p.costStatus === 'unknown' && <Badge tone="yellow">Cost unknown</Badge>}
                            {p.costStatus === 'estimated' && <Badge tone="yellow">Estimated cost</Badge>}
                          </td>
                          <td className="text-right">{p.quantity} {p.unit}</td>
                          <td className="text-right">{money(p.revenue)}</td>
                          <td className="text-right">{money(p.confirmedGrossProfit ?? p.profit)}</td>
                          <td className="text-right text-amber-600">
                            {p.estimatedRevenue > 0 || p.estimatedGrossProfit > 0 ? money(p.estimatedGrossProfit ?? 0) : '—'}
                          </td>
                          <td className="text-right text-amber-600">
                            {p.unknownCostRevenue > 0 ? money(p.unknownCostRevenue) : '—'}
                            {p.unknownCostSales > 0 && <div className="text-[11px]">{p.unknownCostSales} sale(s)</div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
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

          {hasIncomplete && (
            <Card className="mb-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Records needing attention</h2>
                  <p className="text-xs text-slate-400">
                    Count unknown stock, enter missing purchase costs, or review sales affected by unknown costs.
                  </p>
                </div>
                <Link to="/inventory" className="text-xs font-semibold text-brand-600 hover:underline">
                  Open inventory
                </Link>
              </div>
              {incompleteProducts.length > 0 && (
                <div className="mb-3 overflow-x-auto">
                  <table className="table min-w-[520px]">
                    <thead>
                      <tr><th>Product</th><th>Stock status</th><th className="text-right">Stock</th><th>Cost status</th></tr>
                    </thead>
                    <tbody>
                      {incompleteProducts.slice(0, 15).map((p: any) => (
                        <tr key={p.id}>
                          <td>{p.name}</td>
                          <td>
                            <Badge tone="yellow">{p.stockStatus.replace('_', ' ')}</Badge>
                          </td>
                          <td className="text-right">
                            {p.stockStatus === 'known' || p.stockStatus === 'out_of_stock'
                              ? `${Number(p.quantityOnHand)} ${p.unit}`
                              : 'Unknown'}
                          </td>
                          <td>
                            <Badge tone="yellow">{p.costStatus}</Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {unknownCostSales.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-slate-500">Sales with unknown cost basis</p>
                  <ul className="space-y-1 text-xs">
                    {unknownCostSales.slice(0, 10).map((s: any) => (
                      <li key={s.id} className="flex items-center justify-between gap-2">
                        <span>
                          {s.number} · {new Date(s.createdAt).toLocaleDateString()} ·{' '}
                          {(s.items ?? []).map((it: any) => it.productName).join(', ')}
                        </span>
                        <span className="text-amber-600">
                          {money(Number(s.unknownCostRevenue || s.total))} — profit not determined
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          )}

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
                      <td className="text-right">{p.stockValue == null ? 'Unavailable' : money(p.stockValue)}</td>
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
