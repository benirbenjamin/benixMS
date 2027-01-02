import { Link } from 'react-router-dom';
import { Bot, HeartHandshake, ShieldCheck, Sparkles } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { PublicLayout } from '../components/PublicLayout';

export function About() {
  const { t } = useI18n();
  return (
    <PublicLayout>
      <section className="mx-auto max-w-5xl px-4 py-14">
        <div className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-600 dark:text-brand-400">{t('public.about_eyebrow')}</p>
          <h1 className="mt-2 font-display text-4xl font-bold text-slate-900 dark:text-white sm:text-5xl">{t('public.about_title')}</h1>
          <p className="mt-4 text-base leading-relaxed text-slate-600 dark:text-slate-300">{t('public.about_intro')}</p>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-3">
          {[
            { icon: ShieldCheck, title: 'public.about_value_1_title', desc: 'public.about_value_1_desc' },
            { icon: Sparkles, title: 'public.about_value_2_title', desc: 'public.about_value_2_desc' },
            { icon: Bot, title: 'public.about_value_3_title', desc: 'public.about_value_3_desc' },
          ].map((v) => (
            <div key={v.title} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <v.icon className="mb-3 h-6 w-6 text-brand-600" />
              <h2 className="text-sm font-bold">{t(v.title)}</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t(v.desc)}</p>
            </div>
          ))}
        </div>
        <div className="mt-10 rounded-2xl bg-slate-50 p-6 dark:bg-slate-900/60">
          <div className="flex items-start gap-3">
            <HeartHandshake className="mt-0.5 h-5 w-5 text-emerald-600" />
            <div>
              <h2 className="text-sm font-bold">{t('public.about_mission_title')}</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t('public.about_mission')}</p>
            </div>
          </div>
        </div>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/contact" className="btn-primary">{t('public.nav_contact')}</Link>
          <Link to="/pricing" className="btn-secondary">{t('public.see_pricing')}</Link>
        </div>
      </section>
    </PublicLayout>
  );
}
