import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { useAuth } from '../lib/auth';
import { PublicLayout } from '../components/PublicLayout';
import { Card, Spinner } from '../components/ui';

const CURRENCIES = ['RWF', 'USD', 'EUR', 'KES', 'UGX', 'TZS', 'NGN', 'GHS', 'ZAR', 'GBP'];
const PLAN_MONTHS = [1, 3, 6, 12];

export function Pricing() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [months, setMonths] = useState(1);
  const [currency, setCurrency] = useState('RWF');

  const { data: plans = [], isLoading } = useQuery({ queryKey: ['plans'], queryFn: () => api.listPlans() });
  const { data: fx } = useQuery({
    queryKey: ['exchange-rates', 'RWF'],
    queryFn: () => api.exchangeRates('RWF'),
    staleTime: 5 * 60 * 1000,
  });

  const rate = currency === 'RWF' ? 1 : fx?.rates?.[currency];
  const convert = useMemo(() => (amount: number) => (rate ? amount * rate : amount), [rate]);

  function planPrice(plan: any) {
    const base = (() => {
      if (months === 3 && plan.quarterlyPrice != null) return Number(plan.quarterlyPrice);
      if (months === 6 && plan.semiAnnualPrice != null) return Number(plan.semiAnnualPrice);
      if (months === 12 && plan.yearlyPrice != null) return Number(plan.yearlyPrice);
      return Number(plan.monthlyPrice) * months;
    })();
    return base;
  }

  return (
    <PublicLayout>
      <section className="mx-auto max-w-6xl px-4 py-14">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-600 dark:text-brand-400">
            {t('public.pricing_eyebrow')}
          </p>
          <h1 className="mt-2 font-display text-4xl font-bold text-slate-900 dark:text-white sm:text-5xl">
            {t('public.pricing_title')}
          </h1>
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{t('public.pricing_subtitle')}</p>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
          <div className="flex flex-wrap items-center justify-center gap-2">
            {PLAN_MONTHS.map((m) => (
              <button
                key={m}
                onClick={() => setMonths(m)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                  months === m ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {m} {t('public.months')}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-slate-500">{t('public.pay_in')}</span>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="input w-auto py-1.5"
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        {currency !== 'RWF' && (
          <p className="mt-2 text-center text-xs text-slate-400">
            {rate
              ? `${t('public.live_rate')}: 1 RWF = ${rate.toFixed(4)} ${currency}`
              : t('public.live_rate_loading')}
          </p>
        )}

        {isLoading ? (
          <div className="flex justify-center py-16"><Spinner className="h-6 w-6" /></div>
        ) : (
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {plans.map((plan: any, index: number) => {
              const limits = plan.limits ?? {};
              const price = convert(planPrice(plan));
              const highlight = index === 1;
              return (
                <Card key={plan.id} className={`flex flex-col ${highlight ? 'border-brand-400 ring-2 ring-brand-100 dark:ring-brand-900/50' : ''}`}>
                  {highlight && (
                    <span className="mb-2 inline-flex w-fit rounded-full bg-brand-600 px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                      {t('public.most_popular')}
                    </span>
                  )}
                  <h2 className="text-lg font-bold">{plan.name}</h2>
                  <p className="mt-1 min-h-[2.5rem] text-xs text-slate-500 dark:text-slate-400">{plan.description}</p>
                  <p className="mt-3 font-display text-3xl font-bold text-brand-600 dark:text-brand-400">
                    {formatMoney(price, currency)}
                    <span className="ml-1 text-xs font-sans font-normal text-slate-400">
                      / {months} {t('public.months')}
                    </span>
                  </p>
                  {currency !== 'RWF' && (
                    <p className="text-[11px] text-slate-400">
                      ≈ {formatMoney(planPrice(plan), 'RWF')} · {t('public.live_conversion')}
                    </p>
                  )}
                  <ul className="mt-4 flex-1 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                    <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> {t('public.limit_products')}: {limits.maxProducts ?? t('public.unlimited')}</li>
                    <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> {t('public.limit_employees')}: {limits.maxEmployees ?? t('public.unlimited')}</li>
                    <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> {t('public.limit_branches')}: {limits.maxBranches ?? t('public.unlimited')}</li>
                    <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> {t('public.limit_devices')}: {limits.maxDevices ?? t('public.unlimited')}</li>
                    <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> {t('public.limit_ai')}: {limits.aiRequestsPerMonth ?? t('public.unlimited')}</li>
                    {(plan.features ?? []).slice(0, 4).map((f: string) => (
                      <li key={f} className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> {f}</li>
                    ))}
                  </ul>
                  <Link
                    to={user ? '/subscription' : '/register'}
                    className={`mt-5 ${highlight ? 'btn-primary' : 'btn-secondary'} w-full`}
                  >
                    {user ? t('public.manage_subscription') : t('public.get_started')}
                  </Link>
                </Card>
              );
            })}
          </div>
        )}
        <p className="mt-8 text-center text-xs text-slate-400">{t('public.pricing_note')}</p>
      </section>
    </PublicLayout>
  );
}
