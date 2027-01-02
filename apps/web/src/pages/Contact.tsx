import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Mail, MessageCircle, Phone, Send } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { PublicLayout } from '../components/PublicLayout';
import { Button, Card, ErrorText, Field, Input, Textarea } from '../components/ui';

export function Contact() {
  const { t } = useI18n();
  const { user, business } = useAuth();
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    subject: '',
    message: '',
  });
  const [created, setCreated] = useState<any | null>(null);
  const [error, setError] = useState('');

  const submitMut = useMutation({
    mutationFn: () =>
      api.submitContactTicket({
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || undefined,
        subject: form.subject.trim(),
        message: form.message.trim(),
      }),
    onSuccess: (ticket: any) => {
      setError('');
      setCreated(ticket);
      setForm({ name: '', email: '', phone: '', subject: '', message: '' });
    },
    onError: (err) => setError(apiErrorMessage(err)),
  });

  return (
    <PublicLayout>
      <section className="mx-auto max-w-6xl px-4 py-14">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-widest text-brand-600 dark:text-brand-400">{t('public.contact_eyebrow')}</p>
          <h1 className="mt-2 font-display text-4xl font-bold text-slate-900 dark:text-white sm:text-5xl">{t('public.contact_title')}</h1>
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{t('public.contact_subtitle')}</p>
        </div>

        <div className="mt-10 grid gap-6 lg:grid-cols-5">
          <div className="space-y-3 lg:col-span-2">
            <a href="mailto:benirabok@gmail.com" className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 transition hover:border-brand-300 dark:border-slate-800 dark:bg-slate-900">
              <Mail className="h-5 w-5 text-brand-600" />
              <div>
                <p className="text-xs text-slate-400">{t('common.email')}</p>
                <p className="text-sm font-semibold">benirabok@gmail.com</p>
              </div>
            </a>
            <a href="https://wa.me/250783987223" target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 transition hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-900">
              <MessageCircle className="h-5 w-5 text-emerald-600" />
              <div>
                <p className="text-xs text-slate-400">WhatsApp</p>
                <p className="text-sm font-semibold">0783 987 223</p>
              </div>
            </a>
            <a href="tel:+250783987223" className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 transition hover:border-brand-300 dark:border-slate-800 dark:bg-slate-900">
              <Phone className="h-5 w-5 text-amber-600" />
              <div>
                <p className="text-xs text-slate-400">{t('public.contact_phone')}</p>
                <p className="text-sm font-semibold">0783 987 223</p>
              </div>
            </a>
            {user && (
              <Link to="/support" className="btn-secondary w-full">{t('public.view_my_tickets')}</Link>
            )}
          </div>

          <Card className="lg:col-span-3">
            {created ? (
              <div className="space-y-3 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <Send className="h-5 w-5" />
                </div>
                <h2 className="text-lg font-bold">{t('public.ticket_created_title')}</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {t('public.ticket_created_desc')} <strong>{created.number}</strong>
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {user && (
                    <Link to="/support" className="btn-primary">{t('public.view_my_tickets')}</Link>
                  )}
                  <Button variant="secondary" onClick={() => setCreated(null)}>{t('public.send_another')}</Button>
                </div>
              </div>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitMut.mutate();
                }}
              >
                <h2 className="text-base font-bold">{t('public.ticket_form_title')}</h2>
                <ErrorText>{error}</ErrorText>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={`${t('common.name')} *`}>
                    <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder={user?.name ?? ''} />
                  </Field>
                  <Field label={`${t('common.email')} *`}>
                    <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required placeholder={user?.email ?? 'you@example.com'} />
                  </Field>
                  <Field label={t('public.contact_phone')}>
                    <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder={business?.phone ?? '0788…'} />
                  </Field>
                  <Field label={`${t('public.ticket_subject')} *`}>
                    <Input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} required placeholder="e.g. Payment issue" />
                  </Field>
                </div>
                <Field label={`${t('public.ticket_message')} *`}>
                  <Textarea rows={5} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} required />
                </Field>
                <Button type="submit" loading={submitMut.isPending} disabled={!form.name || !form.email || !form.subject || !form.message}>
                  <Send className="h-4 w-4" /> {t('public.submit_ticket')}
                </Button>
              </form>
            )}
          </Card>
        </div>
      </section>
    </PublicLayout>
  );
}
