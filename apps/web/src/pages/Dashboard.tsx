import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bot, Package, ReceiptText, TrendingUp } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { BreakdownPie, BarSeriesChart } from '../components/Charts';
import { Card, EmptyState, PageHeader, Spinner, StatCard } from '../components/ui';

export function Dashboard() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const currency = business?.currency ?? 'RWF';

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', businessId],
    queryFn: () => api.dashboard(businessId!),
    enabled: Boolean(businessId),
  });

  if (isLoading || !data) {
    return (
      <div className="flex justify-center py-20">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  const money = (n: number) => formatMoney(n, currency);
  const prev = data.month.previousMonth;
  const diff = (cur: number, before: number) => {
    if (!before) return null;
    return Math.round(((cur - before) / before) * 100);
  };
  const revDiff = diff(data.month.revenue, prev.revenue);

  return (
    <div>
      <PageHeader
        title={t('dashboard.title')}
        subtitle={business?.name}
        actions={
          <>
            <Link to="/pos" className="btn-primary">
              <ReceiptText className="h-4 w-4" /> {t('nav.pos')}
            </Link>
            <Link to="/ai" className="btn-secondary">
              <Bot className="h-4 w-4" /> {t('nav.ai_assistant')}
            </Link>
          </>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label={t('dashboard.today_sales')} value={money(data.today.sales)} hint={`${data.today.salesCount} sale(s)`} tone="blue" />
        <StatCard label={t('dashboard.today_gross_profit')} value={money(data.today.grossProfit)} tone="green" />
        <StatCard label={t('dashboard.today_net_profit')} value={money(data.today.netProfit)} hint={`${t('dashboard.today_expenses')}: ${money(data.today.expenses)}`} tone={data.today.netProfit >= 0 ? 'green' : 'red'} />
        <StatCard label={t('dashboard.money_received')} value={money(data.today.moneyReceived)} tone="blue" />
        <StatCard label={t('dashboard.today_purchases')} value={money(data.today.purchases)} tone="slate" />
        <StatCard label={t('dashboard.outstanding_credit')} value={money(data.debts.customerDebts)} hint={`${t('reports.supplier_debts')}: ${money(data.debts.supplierDebts)}`} tone="amber" />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold">{t('dashboard.monthly_revenue')}</h2>
              <p className="text-xs text-slate-400">{t('common.this_month')}</p>
            </div>
            <TrendingUp className="h-4 w-4 text-brand-600" />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <p className="text-xs text-slate-500">{t('reports.revenue')}</p>
              <p className="text-lg font-bold">{money(data.month.revenue)}</p>
              {revDiff !== null && (
                <p className={`text-xs ${revDiff >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                  {revDiff >= 0 ? '+' : ''}
                  {revDiff}% {t('dashboard.compare')}
                </p>
              )}
            </div>
            <div>
              <p className="text-xs text-slate-500">{t('dashboard.monthly_gross_profit')}</p>
              <p className="text-lg font-bold">{money(data.month.grossProfit)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">{t('dashboard.monthly_net_profit')}</p>
              <p className="text-lg font-bold">{money(data.month.netProfit)}</p>
              <p className="text-xs text-slate-400">{t('dashboard.monthly_expenses')}: {money(data.month.expenses)}</p>
            </div>
          </div>
          <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-400 dark:border-slate-800">
            {t('dashboard.prev_month')}: {money(prev.revenue)} revenue · {money(prev.netProfit)} net profit
          </div>
        </Card>

        <Card>
          <h2 className="mb-2 text-sm font-semibold">{t('reports.payment_breakdown')}</h2>
          {data.paymentBreakdown.length > 0 ? (
            <BreakdownPie data={data.paymentBreakdown} nameKey="method" valueKey="amount" height={200} />
          ) : (
            <EmptyState title={t('common.no_data')} />
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">{t('dashboard.top_products')}</h2>
            <Package className="h-4 w-4 text-slate-400" />
          </div>
          {data.topProducts.length > 0 ? (
            <>
              <BarSeriesChart
                data={data.topProducts.map((p: any) => ({ name: p.name, revenue: p.revenue }))}
                xKey="name"
                yKey="revenue"
                money
                height={200}
              />
              <ul className="mt-3 space-y-1 text-sm">
                {data.topProducts.map((p: any) => (
                  <li key={p.productId} className="flex justify-between">
                    <span>{p.name}</span>
                    <span className="text-slate-500">
                      {p.quantity} {p.unit} · {money(p.revenue)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <EmptyState title={t('common.no_data')} />
          )}
        </Card>

        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">{t('dashboard.low_stock')}</h2>
            <Link to="/inventory" className="text-xs text-brand-600 hover:underline">
              {t('common.view')}
            </Link>
          </div>
          {data.lowStock.length > 0 ? (
            <ul className="space-y-2 text-sm">
              {data.lowStock.slice(0, 8).map((p: any) => (
                <li key={p.id} className="flex items-center justify-between">
                  <span>{p.name}</span>
                  <span className={p.stockLevel === 'out' ? 'text-red-600' : 'text-amber-600'}>
                    {p.quantityOnHand} {p.unit} (min {p.minStockLevel})
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={t('common.no_data')} />
          )}
        </Card>
      </div>
    </div>
  );
}
