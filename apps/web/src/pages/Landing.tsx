import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Bot,
  Boxes,
  CheckCircle2,
  CreditCard,
  PackageCheck,
  ReceiptText,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { PublicLayout } from '../components/PublicLayout';

const FEATURES = [
  { icon: ReceiptText, key: 'pos', tone: 'bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-300' },
  { icon: Boxes, key: 'inventory', tone: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-300' },
  { icon: Truck, key: 'purchases', tone: 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-300' },
  { icon: TrendingUp, key: 'analytics', tone: 'bg-purple-50 text-purple-600 dark:bg-purple-950/50 dark:text-purple-300' },
  { icon: Users, key: 'customers', tone: 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300' },
  { icon: Bot, key: 'ai', tone: 'bg-brand-50 text-brand-600 dark:bg-brand-950/50 dark:text-brand-300' },
  { icon: Bell, key: 'notifications', tone: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-950/50 dark:text-cyan-300' },
  { icon: Smartphone, key: 'devices', tone: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200' },
];

export function Landing() {
  const { user } = useAuth();
  const { t } = useI18n();
  const dashboardLink = user ? '/dashboard' : '/register';

  return (
    <PublicLayout>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,rgba(31,79,230,0.12),transparent)] dark:bg-[radial-gradient(60%_50%_at_50%_0%,rgba(31,79,230,0.22),transparent)]" />
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-14 lg:grid-cols-2 lg:pt-20">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-200">
              <Sparkles className="h-3.5 w-3.5" /> {t('public.hero_badge')}
            </span>
            <h1 className="mt-5 font-display text-4xl font-bold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-5xl">
              {t('public.hero_title_1')}{' '}
              <span className="text-brand-600 dark:text-brand-400">{t('public.hero_title_2')}</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300 sm:text-lg">
              {t('public.hero_subtitle')}
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link to={dashboardLink} className="btn-primary px-5 py-3 text-base">
                {t('public.hero_cta')} <ArrowRight className="h-4 w-4" />
              </Link>
              <Link to="/pricing" className="btn-secondary px-5 py-3 text-base">
                {t('public.see_pricing')}
              </Link>
            </div>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
              {['free_trial', 'offline', 'multicurrency'].map((k) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" /> {t(`public.hero_trust_${k}`)}
                </span>
              ))}
            </div>
          </div>

          {/* Dashboard preview mock */}
          <div className="relative">
            <div className="absolute -inset-4 -z-10 rounded-[2rem] bg-gradient-to-tr from-brand-200/50 via-emerald-100/50 to-transparent blur-2xl dark:from-brand-900/30 dark:via-emerald-900/20" />
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/60">
                <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                <span className="ml-2 text-[11px] font-medium text-slate-400">BenixMS — Dashboard</span>
              </div>
              <div className="grid gap-3 p-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Today's sales</p>
                  <p className="mt-1 text-lg font-bold text-brand-600">1,284,500 RWF</p>
                  <p className="text-[10px] text-emerald-600">+18% vs yesterday</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Confirmed profit</p>
                  <p className="mt-1 text-lg font-bold text-emerald-600">312,800 RWF</p>
                  <p className="text-[10px] text-slate-400">Based on real purchase costs</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 sm:col-span-2 dark:border-slate-800">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Sales this week</p>
                    <BarChart3 className="h-3.5 w-3.5 text-brand-500" />
                  </div>
                  <div className="flex h-24 items-end gap-2">
                    {[38, 52, 44, 68, 58, 80, 72].map((h, i) => (
                      <div key={i} className="flex-1 rounded-t-md bg-gradient-to-t from-brand-500 to-brand-300" style={{ height: `${h}%` }} />
                    ))}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Stock alerts</p>
                  <ul className="mt-1.5 space-y-1 text-[11px]">
                    <li className="flex justify-between"><span>Rice 25kg</span><span className="text-amber-600">12 left</span></li>
                    <li className="flex justify-between"><span>Cooking oil 1L</span><span className="text-red-600">Out</span></li>
                    <li className="flex justify-between"><span>Sugar 1kg</span><span className="text-emerald-600">84 left</span></li>
                  </ul>
                </div>
                <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Top products</p>
                  <ul className="mt-1.5 space-y-1 text-[11px]">
                    <li className="flex justify-between"><span>Rice</span><span className="font-semibold">450,000</span></li>
                    <li className="flex justify-between"><span>Oil</span><span className="font-semibold">280,000</span></li>
                    <li className="flex justify-between"><span>Soap</span><span className="font-semibold">96,500</span></li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Stats strip */}
      <section className="border-y border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/50">
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-4 px-4 py-8 text-center sm:grid-cols-4">
          {[
            { value: '100%', key: 'costs' },
            { value: '2 min', key: 'setup' },
            { value: 'Web + APK', key: 'devices' },
            { value: '24/7', key: 'support' },
          ].map((s) => (
            <div key={s.key}>
              <p className="font-display text-2xl font-bold text-brand-600 dark:text-brand-400">{s.value}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t(`public.stat_${s.key}`)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-600 dark:text-brand-400">
            {t('public.features_eyebrow')}
          </p>
          <h2 className="mt-2 font-display text-3xl font-bold text-slate-900 dark:text-white sm:text-4xl">
            {t('public.features_title')}
          </h2>
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{t('public.features_subtitle')}</p>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div key={f.key} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
              <div className={`mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl ${f.tone}`}>
                <f.icon className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t(`public.feature_${f.key}_title`)}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t(`public.feature_${f.key}_desc`)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works / system management visual */}
      <section className="bg-slate-50 py-16 dark:bg-slate-900/40">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 lg:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
              {t('public.how_eyebrow')}
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold text-slate-900 dark:text-white">
              {t('public.how_title')}
            </h2>
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{t('public.how_subtitle')}</p>
            <div className="mt-6 space-y-4">
              {[
                { icon: PackageCheck, key: 'step1' },
                { icon: ReceiptText, key: 'step2' },
                { icon: BarChart3, key: 'step3' },
              ].map((s, i) => (
                <div key={s.key} className="flex gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white">
                    {i + 1}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{t(`public.${s.key}_title`)}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t(`public.${s.key}_desc`)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { icon: Wallet, titleKey: 'how_card_debts', value: '3,300 RWF', tone: 'text-amber-600' },
              { icon: ShieldCheck, titleKey: 'how_card_costs', value: t('public.how_card_costs_value'), tone: 'text-emerald-600' },
              { icon: CreditCard, titleKey: 'how_card_plans', value: t('public.how_card_plans_value'), tone: 'text-brand-600' },
              { icon: Bell, titleKey: 'how_card_review', value: t('public.how_card_review_value'), tone: 'text-rose-500' },
            ].map((c) => (
              <div key={c.titleKey} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <c.icon className="mb-2 h-5 w-5 text-brand-600" />
                <p className="text-[11px] font-medium text-slate-400">{t(`public.${c.titleKey}`)}</p>
                <p className={`mt-1 text-sm font-bold ${c.tone}`}>{c.value}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <div className="overflow-hidden rounded-3xl bg-gradient-to-r from-brand-700 via-brand-600 to-emerald-600 px-6 py-12 text-center text-white shadow-xl sm:px-12">
          <h2 className="font-display text-3xl font-bold sm:text-4xl">{t('public.cta_title')}</h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm text-white/85">{t('public.cta_subtitle')}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link to={dashboardLink} className="rounded-lg bg-white px-5 py-3 text-sm font-bold text-brand-700 hover:bg-brand-50">
              {t('public.cta_button')}
            </Link>
            <Link to="/contact" className="rounded-lg border border-white/40 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10">
              {t('public.nav_contact')}
            </Link>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
