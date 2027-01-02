import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { BUSINESS_TYPES, CURRENCIES } from '@benixms/shared';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Button, ErrorText, Field, Input, Select } from '../components/ui';

export function Onboarding() {
  const { t, lang } = useI18n();
  const { reload, memberships, businessId } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [businessType, setBusinessType] = useState('retail');
  const [currency, setCurrency] = useState('RWF');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [type, setType] = useState('retail');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.createBusiness({ name, businessType, currency, language: lang, phone, address, defaultBranchName: 'Main' });
      await reload();
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 dark:bg-slate-950">
      <div className="w-full max-w-lg">
        <div className="card p-6">
          <h1 className="mb-1 text-lg font-bold">{t('auth.business_name')}</h1>
          <p className="mb-4 text-sm text-slate-500">
            {memberships.length > 0 ? 'Create another business or continue to an existing one.' : 'Set up your business to start using BenixMS.'}
          </p>
          {memberships.length > 0 && businessId && (
            <Button variant="secondary" className="mb-4 w-full" onClick={() => navigate('/dashboard')}>
              Continue to existing business
            </Button>
          )}
          <form onSubmit={submit} className="space-y-4">
            <ErrorText>{error}</ErrorText>
            <Field label={t('auth.business_name')}>
              <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dukunda Shop" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('auth.business_type')}>
                <Select value={type} onChange={(e) => { setType(e.target.value); setBusinessType(e.target.value); }}>
                  {BUSINESS_TYPES.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('common.currency')}>
                <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label={`${t('settings.phone')} (${t('common.optional')})`}>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Field label={`${t('settings.address')} (${t('common.optional')})`}>
              <Input value={address} onChange={(e) => setAddress(e.target.value)} />
            </Field>
            <Button type="submit" loading={busy} className="w-full">
              {t('common.save')}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
