import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage, formatDate, formatMoney } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Badge, Button, Card, ErrorText, PageHeader, Spinner } from '../components/ui';
import { useToast } from '../components/Toast';

function paymentErrorDetail(err: unknown): { message: string; detail: string } {
  const anyErr = (err ?? {}) as { status?: number; code?: string; message?: string; details?: unknown };
  const message = apiErrorMessage(err);
  const meta: string[] = [];
  if (anyErr.status) meta.push(`HTTP ${anyErr.status}`);
  if (anyErr.code) meta.push(anyErr.code);
  const htmlHint =
    anyErr.details && typeof anyErr.details === 'object' && (anyErr.details as { htmlResponse?: boolean }).htmlResponse
      ? 'The server returned an HTML error page instead of JSON.'
      : '';
  const detail = [meta.join(' · '), htmlHint].filter(Boolean).join(' — ');
  return { message, detail };
}

const MONTH_OPTIONS = [
  { months: 1, label: '1 month' },
  { months: 3, label: '3 months' },
  { months: 6, label: '6 months' },
  { months: 12, label: '12 months' },
];

export function SubscriptionPage() {
  const { businessId, business } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [months, setMonths] = useState(1);
  const [currency, setCurrency] = useState('RWF');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [reference, setReference] = useState('');
  const [checkoutUrl, setCheckoutUrl] = useState('');

  const { data: sub, isLoading } = useQuery({
    queryKey: ['subscription', businessId],
    queryFn: () => api.getSubscription(businessId!),
    enabled: Boolean(businessId),
  });
  const { data: plans = [] } = useQuery({
    queryKey: ['plans'],
    queryFn: () => api.listPlans(),
  });
  const { data: fx } = useQuery({
    queryKey: ['exchange-rates', 'RWF'],
    queryFn: () => api.exchangeRates('RWF'),
    staleTime: 5 * 60 * 1000,
  });
  const paymentCurrencies = ['RWF', 'USD', 'EUR', 'GBP', 'KES', 'UGX', 'TZS', 'NGN', 'GHS', 'ZAR'];
  const fxRate = currency === 'RWF' ? 1 : fx?.rates?.[currency];

  const payMut = useMutation({
    mutationFn: (planId: string) => api.initiateSubscriptionPayment(businessId!, { planId, months, currency }),
    onSuccess: (res: any) => {
      setError('');
      setReference(res.reference ?? '');
      setCheckoutUrl(res.checkoutUrl ?? '');
      const amountText = res.quote
        ? `${Number(res.quote.amount).toLocaleString()} ${res.quote.currency} (1 ${res.quote.baseCurrency} = ${Number(res.quote.rate).toFixed(4)} ${res.quote.currency}, live rate)`
        : '';
      setInfo(`Payment initiated on Flutterwave${amountText ? ` for ${amountText}` : ''}. Complete the payment on the Flutterwave checkout page and it will be confirmed automatically.`);
      toast.showToast('Flutterwave checkout created', 'success', amountText || 'Redirecting to the checkout page…');
      if (res.checkoutUrl) window.open(res.checkoutUrl, '_blank');
      void qc.invalidateQueries({ queryKey: ['subscription'] });
    },
    onError: (e) => {
      const { message, detail } = paymentErrorDetail(e);
      setError(detail ? `${message} (${detail})` : message);
      setInfo('');
      toast.showToast('Payment could not be started', 'error', detail ? `${message} — ${detail}` : message);
    },
    onMutate: () => {
      setError('');
      setInfo('Contacting Flutterwave and converting the amount using the live exchange rate…');
    },
  });

  useEffect(() => {
    const ref = params.get('reference');
    if (!ref || !businessId) return;
    setReference(ref);
    setInfo('Checking payment status with Flutterwave...');
    let cancelled = false;
    let done = false;
    async function check() {
      try {
        const payment: any = await api.verifySubscriptionPayment(businessId!, ref!);
        if (cancelled) return;
        if (payment.status === 'PAID') {
          done = true;
          setInfo('Payment successful! Your subscription has been activated.');
          toast.showToast('Payment confirmed — subscription activated', 'success');
          void qc.invalidateQueries({ queryKey: ['subscription'] });
        } else if (payment.status === 'FAILED') {
          done = true;
          setInfo('Payment failed or was cancelled. You can try again.');
          toast.showToast('Payment failed', 'error', 'Flutterwave reported the payment as failed or cancelled.');
        } else {
          setInfo('Payment pending. Waiting for Flutterwave confirmation...');
        }
      } catch {
        // Keep waiting; webhook settlement may still be in flight.
      }
    }
    void check();
    const timer = setInterval(() => {
      if (done) {
        clearInterval(timer);
        return;
      }
      void check();
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [businessId, params, qc]);

  async function verifyPayment() {
    if (!reference) return;
    try {
      const payment: any = await api.verifySubscriptionPayment(businessId!, reference);
      setInfo(`Payment status: ${payment.status}`);
      void qc.invalidateQueries({ queryKey: ['subscription'] });
    } catch (e) {
      const { message, detail } = paymentErrorDetail(e);
      setError(detail ? `${message} (${detail})` : message);
      toast.showToast('Could not verify payment', 'error', detail ? `${message} — ${detail}` : message);
    }
  }

  if (isLoading || !sub) {
    return <div className="flex justify-center py-20"><Spinner className="h-6 w-6" /></div>;
  }

  const access = sub.access;
  const stateTone = access.state === 'active' ? 'green' : access.state === 'expired' || access.state === 'none' ? 'red' : 'yellow';

  return (
    <div>
      <PageHeader title={t('subscription.title')} />

      <Card className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase text-slate-400">{t('subscription.plan')}</p>
            <p className="text-lg font-bold">{sub.plan?.name ?? '—'}</p>
          </div>
          <Badge tone={stateTone}>{access.state}</Badge>
        </div>
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <p>{t('subscription.status')}: <strong>{access.state}</strong></p>
          <p>{t('subscription.expires_on')}: <strong>{formatDate(sub.subscription?.currentPeriodEnd)}</strong></p>
          <p>
            {access.daysRemainingInPeriod > 0
              ? t('subscription.days_left', { days: access.daysRemainingInPeriod })
              : `${t('subscription.grace_days_left')}: ${access.graceDaysLeft}`}
          </p>
        </div>
        <p className="mt-2 text-sm text-slate-500">{access.message}</p>
        {sub.subscription?.customMonthlyPrice != null && (
          <p className="mt-2 rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800 dark:bg-brand-900/30 dark:text-brand-200">
            Your negotiated price for {sub.plan?.name}: <strong>{formatMoney(Number(sub.subscription.customMonthlyPrice), business?.currency ?? 'RWF')} / month</strong>
            {sub.subscription.customPriceNote ? ` — ${sub.subscription.customPriceNote}` : ''}
          </p>
        )}
      </Card>

      {error && <div className="mb-3"><ErrorText>{error}</ErrorText></div>}
      {info && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800">
          <span>{info}</span>
          {checkoutUrl && (
            <a
              href={checkoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-semibold text-brand-600 hover:underline"
            >
              Open Flutterwave checkout
            </a>
          )}
          {reference && (
            <>
              <span className="text-xs text-slate-400">Ref: {reference}</span>
              <Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => void verifyPayment()}>
                Verify payment
              </Button>
            </>
          )}
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium">{t('subscription.renew')} — duration:</span>
        {MONTH_OPTIONS.map((o) => (
          <button
            key={o.months}
            onClick={() => setMonths(o.months)}
            className={`rounded-lg px-3 py-1 text-sm ${
              months === o.months ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800'
            }`}
          >
            {o.label}
          </button>
        ))}
        <label className="flex items-center gap-2 text-sm">
          <span className="text-slate-500">Pay in</span>
          <select className="input w-auto py-1.5" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {paymentCurrencies.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        {currency !== 'RWF' && (
          <span className="text-xs text-slate-400">
            {fxRate ? `Live rate: 1 RWF = ${fxRate.toFixed(4)} ${currency}` : 'Loading live exchange rate…'}
          </span>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((plan: any) => {
          const customForThisPlan =
            sub.subscription && sub.subscription.planId === plan.id && sub.subscription.customMonthlyPrice != null
              ? Number(sub.subscription.customMonthlyPrice)
              : null;
          const basePrice = (() => {
            if (customForThisPlan !== null) return customForThisPlan * months;
            if (months === 3 && plan.quarterlyPrice != null) return Number(plan.quarterlyPrice);
            if (months === 6 && plan.semiAnnualPrice != null) return Number(plan.semiAnnualPrice);
            if (months === 12 && plan.yearlyPrice != null) return Number(plan.yearlyPrice);
            return Number(plan.monthlyPrice) * months;
          })();
          const price = fxRate ? basePrice * fxRate : basePrice;
          const displayCurrency = fxRate ? currency : 'RWF';
          const limits = plan.limits ?? {};
          return (
            <Card key={plan.id} className="flex flex-col">
              <h3 className="text-base font-bold">{plan.name}</h3>
              <p className="mb-2 text-xs text-slate-400">{plan.description}</p>
              <p className="mb-1 text-xl font-bold text-brand-600 dark:text-brand-400">
                {formatMoney(price, displayCurrency)}
              </p>
              {displayCurrency !== 'RWF' && (
                <p className="mb-2 text-xs text-slate-400">
                  ≈ {formatMoney(basePrice, 'RWF')} · live conversion via Flutterwave checkout
                </p>
              )}
              {customForThisPlan !== null && (
                <p className="mb-2 text-xs text-brand-600 dark:text-brand-400">
                  Negotiated price: {formatMoney(customForThisPlan, 'RWF')} / month
                </p>
              )}
              <ul className="mb-4 flex-1 space-y-1 text-xs text-slate-500">
                <li>Products: {limits.maxProducts ?? 'Unlimited'}</li>
                <li>Employees: {limits.maxEmployees ?? 'Unlimited'}</li>
                <li>Branches: {limits.maxBranches ?? 'Unlimited'}</li>
                <li>Devices: {limits.maxDevices ?? 'Unlimited'}</li>
                <li>AI / month: {limits.aiRequestsPerMonth ?? 'Unlimited'}</li>
              </ul>
              <Button loading={payMut.isPending} onClick={() => payMut.mutate(plan.id)}>
                {t('subscription.pay_now')}
              </Button>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
