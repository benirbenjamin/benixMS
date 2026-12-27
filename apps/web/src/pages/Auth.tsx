import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { apiErrorMessage } from '../lib/format';
import { useI18n } from '../lib/i18n';
import { Button, ErrorText, Field, Input, Select } from '../components/ui';

function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  const { t, lang, setLang, languages } = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 dark:bg-slate-950">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-lg font-bold text-white">B</div>
          <span className="text-2xl font-bold">BenixMS</span>
        </div>
        <div className="card p-6">
          <div className="mb-4 flex items-center justify-between">
            <h1 className="text-lg font-bold">{title}</h1>
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value as never)}
              className="input w-auto py-1 text-xs"
              aria-label={t('common.language')}
            >
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nativeLabel}
                </option>
              ))}
            </select>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

export function Login() {
  const { t } = useI18n();
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title={t('auth.login_title')}>
      <form onSubmit={submit} className="space-y-4">
        <ErrorText>{error}</ErrorText>
        <Field label={t('common.email')}>
          <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </Field>
        <Field label={t('common.password')}>
          <Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </Field>
        <Button type="submit" loading={busy} className="w-full">
          {t('auth.sign_in')}
        </Button>
        <div className="flex items-center justify-between text-xs">
          <Link to="/forgot-password" className="text-brand-600 hover:underline">
            {t('auth.forgot_password')}
          </Link>
          <Link to="/register" className="text-brand-600 hover:underline">
            {t('auth.dont_have_account')} {t('auth.sign_up')}
          </Link>
        </div>
      </form>
    </AuthShell>
  );
}

export function Register() {
  const { t } = useI18n();
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [language, setLanguage] = useState('en');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await register({ name, email, password, language });
      navigate('/onboarding', { replace: true });
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title={t('auth.register_title')}>
      <form onSubmit={submit} className="space-y-4">
        <ErrorText>{error}</ErrorText>
        <Field label={t('common.name')}>
          <Input required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t('common.email')}>
          <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </Field>
        <Field label={t('common.password')}>
          <Input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </Field>
        <Field label={t('auth.select_language')}>
          <Select value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="en">English</option>
            <option value="rw">Ikinyarwanda</option>
            <option value="fr">Français</option>
          </Select>
        </Field>
        <Button type="submit" loading={busy} className="w-full">
          {t('auth.create_account')}
        </Button>
        <p className="text-center text-xs text-slate-500">
          {t('auth.already_have_account')}{' '}
          <Link to="/login" className="text-brand-600 hover:underline">
            {t('auth.sign_in')}
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function ForgotPassword() {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [devLink, setDevLink] = useState<string | undefined>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.forgotPassword(email);
      setSent(true);
      setDevLink(res.devLink);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title={t('auth.reset_password')}>
      {sent ? (
        <div className="space-y-3 text-sm">
          <p>If an account exists for {email}, a reset link has been queued for delivery.</p>
          {devLink && (
            <p className="break-all rounded bg-slate-100 p-2 text-xs dark:bg-slate-800">
              Dev link (SMTP not configured):{' '}
              <a className="text-brand-600 underline" href={devLink}>
                {devLink}
              </a>
            </p>
          )}
          <Link to="/login" className="text-brand-600 hover:underline">
            {t('auth.sign_in')}
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <ErrorText>{error}</ErrorText>
          <Field label={t('common.email')}>
            <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" loading={busy} className="w-full">
            {t('common.send')}
          </Button>
          <Link to="/login" className="block text-center text-xs text-brand-600 hover:underline">
            {t('auth.sign_in')}
          </Link>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPassword() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('Passwords do not match');
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword(token, password);
      navigate('/login', { replace: true });
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title={t('auth.reset_password')}>
      <form onSubmit={submit} className="space-y-4">
        <ErrorText>{error}</ErrorText>
        <Field label={t('common.password')}>
          <Input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label={t('common.confirm')}>
          <Input type="password" required minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <Button type="submit" loading={busy} className="w-full">
          {t('common.save')}
        </Button>
      </form>
    </AuthShell>
  );
}

export function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    (async () => {
      try {
        await api.verifyEmail(token);
        setState('ok');
      } catch (err) {
        setState('error');
        setMessage(apiErrorMessage(err));
      }
    })();
  }, [token]);

  return (
    <AuthShell title="Email verification">
      <div className="space-y-3 text-sm">
        {state === 'loading' && <p>Verifying...</p>}
        {state === 'ok' && <p className="text-emerald-600">Your email address has been verified.</p>}
        {state === 'error' && <ErrorText>{message}</ErrorText>}
        <Link to="/login" className="text-brand-600 hover:underline">
          Go to login
        </Link>
      </div>
    </AuthShell>
  );
}
