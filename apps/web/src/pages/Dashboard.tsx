import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, Bot, Package, ReceiptText, TrendingUp } from 'lucide-react';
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
  const incomplete = data.inventoryIncomplete ?? {
    unknownStockCount: 0,
    unknownCostCount: 0,
    estimatedCostCount: 0,
  };
  const todayIncomplete = data.today.profitCompleteness !== 'complete';
  const monthIncomplete = data.month.profitCompleteness !== 'complete';
  const hasIncompleteRecords =
    todayIncomplete ||
    monthIncomplete ||
    incomplete.unknownStockCount > 0 ||
    incomplete.unknownCostCount > 0 ||
    incomplete.estimatedCostCount > 0;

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

      {hasIncompleteRecords && (
        <div className="mb-4 flex flex-wrap items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t('dashboard.incomplete_banner')}</p>
            <p className="text-xs">
              {monthIncomplete
                ? `Profit is incomplete: ${data.month.unknownCostSalesCount} sale(s) this month have unknown purchase costs. Confirmed profit only includes sales with confirmed costs.`
                : 'Some revenue is recorded without a confirmed purchase cost, so profit is not complete yet.'}
              {incomplete.unknownStockCount > 0 && ` ${incomplete.unknownStockCount} product(s) have an unknown stock quantity.`}
              {incomplete.unknownCostCount > 0 && ` ${incomplete.unknownCostCount} product(s) have an unknown purchase cost.`}
              {incomplete.estimatedCostCount > 0 && ` ${incomplete.estimatedCostCount} product(s) only have an estimated cost.`}
            </p>
          </div>
          <Link to="/inventory" className="text-xs font-semibold underline">
            {t('common.review')}
          </Link>
        </div>
      )}

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t('dashboard.today_sales')}
          value={money(data.today.sales)}
          hint={`${data.today.salesCount} sale(s)`}
          tone="blue"
          to="/sales"
        />
        <StatCard
          label={t('dashboard.confirmed_gross_profit')}
          value={money(data.today.confirmedGrossProfit)}
          hint={
            todayIncomplete
              ? t('common.incomplete')
              : `COGS ${money(data.today.confirmedCogs)}`
          }
          tone={todayIncomplete ? 'amber' : 'green'}
          to="/reports"
        />
        {(data.today.estimatedGrossProfit !== 0 || data.today.profitCompleteness === 'estimated') && (
          <StatCard
            label={t('dashboard.estimated_gross_profit')}
            value={money(data.today.estimatedGrossProfit)}
            hint={t('common.not_confirmed')}
            tone="amber"
            to="/reports"
          />
        )}
        {(data.today.unknownCostRevenue > 0 || data.today.unknownCostSalesCount > 0) && (
          <StatCard
            label={t('dashboard.unknown_cost_revenue')}
            value={money(data.today.unknownCostRevenue)}
            hint={`${data.today.unknownCostSalesCount} sale(s) — cost unknown, profit not determined`}
            tone="amber"
            to="/reports"
          />
        )}
        <StatCard
          label={t('dashboard.confirmed_net_profit')}
          value={money(data.today.confirmedNetProfit)}
          hint={`${t('dashboard.today_expenses')}: ${money(data.today.expenses)}${todayIncomplete ? ' · incomplete' : ''}`}
          tone={data.today.confirmedNetProfit >= 0 ? (todayIncomplete ? 'amber' : 'green') : 'red'}
          to="/reports"
        />
        <StatCard label={t('dashboard.money_received')} value={money(data.today.moneyReceived)} tone="blue" to="/sales" />
        <StatCard label={t('dashboard.today_purchases')} value={money(data.today.purchases)} tone="slate" to="/purchases" />
        <StatCard
          label={t('dashboard.outstanding_credit')}
          value={money(data.debts.customerDebts)}
          hint={`${t('reports.supplier_debts')}: ${money(data.debts.supplierDebts)}`}
          tone="amber"
          to="/debts"
        />
        <StatCard
          label={t('dashboard.inventory_value_reliable')}
          value={money(data.inventoryValue ?? 0)}
          hint={
            incomplete.unknownStockCount + incomplete.unknownCostCount > 0
              ? `${incomplete.unknownStockCount} unknown stock · ${incomplete.unknownCostCount} unknown cost`
              : 'All counted products have known cost'
          }
          tone={incomplete.unknownStockCount + incomplete.unknownCostCount > 0 ? 'amber' : 'slate'}
          to="/inventory"
        />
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
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-xs text-slate-500">{t('dashboard.revenue_recorded')}</p>
              <p className="text-lg font-bold">{money(data.month.revenue)}</p>
              {revDiff !== null && (
                <p className={`text-xs ${revDiff >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                  {revDiff >= 0 ? '+' : ''}
                  {revDiff}% {t('dashboard.compare')}
                </p>
              )}
            </div>
            <div>
              <p className="text-xs text-slate-500">{t('dashboard.revenue_confirmed')}</p>
              <p className="text-lg font-bold">{money(data.month.confirmedRevenue)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">{t('dashboard.revenue_unknown')}</p>
              <p className={`text-lg font-bold ${data.month.unknownCostRevenue > 0 ? 'text-amber-600' : ''}`}>
                {money(data.month.unknownCostRevenue)}
              </p>
              {data.month.estimatedRevenue > 0 && (
                <p className="text-xs text-amber-600">Estimated-cost revenue: {money(data.month.estimatedRevenue)}</p>
              )}
            </div>
            <div>
              <p className="text-xs text-slate-500">{t('dashboard.confirmed_cogs')}</p>
              <p className="text-lg font-bold">{money(data.month.confirmedCogs)}</p>
              {data.month.estimatedCogs > 0 && (
                <p className="text-xs text-amber-600">Estimated COGS: {money(data.month.estimatedCogs)}</p>
              )}
            </div>
            <div>
              <p className="text-xs text-slate-500">{t('dashboard.confirmed_gross_profit')}</p>
              <p className="text-lg font-bold">{money(data.month.confirmedGrossProfit)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">{t('dashboard.estimated_gross_profit')}</p>
              <p className="text-lg font-bold text-amber-600">{money(data.month.estimatedGrossProfit)}</p>
              <p className="text-xs text-slate-400">{t('common.not_confirmed')}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">{t('dashboard.confirmed_net_profit')}</p>
              <p className="text-lg font-bold">{money(data.month.confirmedNetProfit)}</p>
              <p className="text-xs text-slate-400">{t('dashboard.monthly_expenses')}: {money(data.month.expenses)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">{t('dashboard.profit_completeness')}</p>
              <p className={`text-sm font-semibold ${monthIncomplete ? 'text-amber-600' : 'text-emerald-600'}`}>
                {data.month.profitCompleteness === 'complete'
                  ? t('common.complete')
                  : data.month.profitCompleteness === 'estimated'
                    ? t('common.estimated_only')
                    : t('common.incomplete')}
              </p>
              {data.month.unknownCostSalesCount > 0 && (
                <p className="text-xs text-amber-600">{data.month.unknownCostSalesCount} sale(s) with unknown cost</p>
              )}
            </div>
          </div>
          <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-400 dark:border-slate-800">
            {t('dashboard.prev_month')}: {money(prev.revenue)} revenue · {money(prev.netProfit)} confirmed net profit ·{' '}
            {money(prev.estimatedGrossProfit ?? 0)} estimated gross profit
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
                  <li key={p.productId}>
                    <Link to={`/inventory?product=${encodeURIComponent(p.productId)}`} className="flex justify-between rounded px-1 py-0.5 hover:bg-slate-50 dark:hover:bg-slate-800">
                      <span>{p.name}</span>
                      <span className="text-right text-slate-500">
                        {p.quantity} {p.unit} · {money(p.revenue)}
                        {p.costStatus === 'unknown' && <span className="block text-[11px] text-amber-600">cost unknown — profit not determined</span>}
                        {p.costStatus === 'estimated' && <span className="block text-[11px] text-amber-600">estimated profit</span>}
                      </span>
                    </Link>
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
                <li key={p.id}>
                  <Link
                    to={`/inventory?product=${encodeURIComponent(p.id)}`}
                    className="flex items-center justify-between rounded px-1 py-0.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <span>{p.name}</span>
                    <span className={p.stockLevel === 'out' ? 'text-red-600' : 'text-amber-600'}>
                      {p.quantityOnHand} {p.unit} (min {p.minStockLevel})
                    </span>
                  </Link>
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
