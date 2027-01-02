import { useI18n } from '../lib/i18n';
import { PublicLayout } from '../components/PublicLayout';

const CONTENT: Record<string, { titleKey: string; introKey: string; sections: { titleKey: string; bodyKey: string }[] }> = {
  privacy: {
    titleKey: 'public.privacy',
    introKey: 'public.legal_privacy_intro',
    sections: [
      { titleKey: 'public.legal_privacy_data_title', bodyKey: 'public.legal_privacy_data_body' },
      { titleKey: 'public.legal_privacy_use_title', bodyKey: 'public.legal_privacy_use_body' },
      { titleKey: 'public.legal_privacy_security_title', bodyKey: 'public.legal_privacy_security_body' },
      { titleKey: 'public.legal_privacy_contact_title', bodyKey: 'public.legal_privacy_contact_body' },
    ],
  },
  terms: {
    titleKey: 'public.terms',
    introKey: 'public.legal_terms_intro',
    sections: [
      { titleKey: 'public.legal_terms_account_title', bodyKey: 'public.legal_terms_account_body' },
      { titleKey: 'public.legal_terms_billing_title', bodyKey: 'public.legal_terms_billing_body' },
      { titleKey: 'public.legal_terms_use_title', bodyKey: 'public.legal_terms_use_body' },
      { titleKey: 'public.legal_terms_end_title', bodyKey: 'public.legal_terms_end_body' },
    ],
  },
  disclaimer: {
    titleKey: 'public.disclaimer',
    introKey: 'public.legal_disclaimer_intro',
    sections: [
      { titleKey: 'public.legal_disclaimer_financial_title', bodyKey: 'public.legal_disclaimer_financial_body' },
      { titleKey: 'public.legal_disclaimer_availability_title', bodyKey: 'public.legal_disclaimer_availability_body' },
      { titleKey: 'public.legal_disclaimer_thirdparty_title', bodyKey: 'public.legal_disclaimer_thirdparty_body' },
    ],
  },
};

export function LegalPage({ kind }: { kind: 'privacy' | 'terms' | 'disclaimer' }) {
  const { t } = useI18n();
  const content = CONTENT[kind];
  return (
    <PublicLayout>
      <article className="mx-auto max-w-3xl px-4 py-14">
        <h1 className="font-display text-4xl font-bold text-slate-900 dark:text-white">{t(content.titleKey)}</h1>
        <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{t(content.introKey)}</p>
        <div className="mt-10 space-y-7">
          {content.sections.map((s) => (
            <section key={s.titleKey}>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">{t(s.titleKey)}</h2>
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-600 dark:text-slate-300">{t(s.bodyKey)}</p>
            </section>
          ))}
        </div>
        <p className="mt-10 text-xs text-slate-400">{t('public.legal_last_updated')}: {new Date().toLocaleDateString()}</p>
      </article>
    </PublicLayout>
  );
}
