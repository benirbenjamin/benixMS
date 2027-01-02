import { useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { Logo } from './Logo';

export function PublicLayout({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);

  const links = [
    { to: '/', label: t('public.nav_home'), end: true },
    { to: '/pricing', label: t('public.nav_pricing') },
    { to: '/about', label: t('public.nav_about') },
    { to: '/contact', label: t('public.nav_contact') },
  ];

  return (
    <div className="min-h-screen bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link to="/" className="flex items-center gap-2">
            <Logo className="h-9 w-9" />
            <span className="text-lg font-bold tracking-tight">BenixMS</span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-2 text-sm font-medium ${
                    isActive
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            {user ? (
              <Link to="/dashboard" className="btn-primary">{t('public.open_dashboard')}</Link>
            ) : (
              <>
                <Link to="/login" className="btn-secondary">{t('common.login')}</Link>
                <Link to="/register" className="btn-primary">{t('public.get_started')}</Link>
              </>
            )}
          </div>
          <button className="md:hidden" onClick={() => setMenuOpen((o) => !o)} aria-label="Menu">
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {menuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950 md:hidden">
            <div className="space-y-1">
              {links.map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end={l.end}
                  onClick={() => setMenuOpen(false)}
                  className="block rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {l.label}
                </NavLink>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              {user ? (
                <Link to="/dashboard" className="btn-primary flex-1" onClick={() => setMenuOpen(false)}>
                  {t('public.open_dashboard')}
                </Link>
              ) : (
                <>
                  <Link to="/login" className="btn-secondary flex-1" onClick={() => setMenuOpen(false)}>{t('common.login')}</Link>
                  <Link to="/register" className="btn-primary flex-1" onClick={() => setMenuOpen(false)}>{t('public.get_started')}</Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main>{children}</main>

      <footer className="mt-16 border-t border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="mb-3 flex items-center gap-2">
              <Logo className="h-8 w-8" />
              <span className="font-bold">BenixMS</span>
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400">{t('public.footer_tagline')}</p>
          </div>
          <div>
            <p className="mb-3 text-sm font-semibold">{t('public.footer_product')}</p>
            <ul className="space-y-2 text-sm text-slate-500 dark:text-slate-400">
              <li><Link to="/pricing" className="hover:text-brand-600">{t('public.nav_pricing')}</Link></li>
              <li><Link to="/login" className="hover:text-brand-600">{t('common.login')}</Link></li>
              <li><Link to="/register" className="hover:text-brand-600">{t('public.get_started')}</Link></li>
            </ul>
          </div>
          <div>
            <p className="mb-3 text-sm font-semibold">{t('public.footer_company')}</p>
            <ul className="space-y-2 text-sm text-slate-500 dark:text-slate-400">
              <li><Link to="/about" className="hover:text-brand-600">{t('public.nav_about')}</Link></li>
              <li><Link to="/contact" className="hover:text-brand-600">{t('public.nav_contact')}</Link></li>
            </ul>
          </div>
          <div>
            <p className="mb-3 text-sm font-semibold">{t('public.footer_legal')}</p>
            <ul className="space-y-2 text-sm text-slate-500 dark:text-slate-400">
              <li><Link to="/privacy" className="hover:text-brand-600">{t('public.privacy')}</Link></li>
              <li><Link to="/terms" className="hover:text-brand-600">{t('public.terms')}</Link></li>
              <li><Link to="/disclaimer" className="hover:text-brand-600">{t('public.disclaimer')}</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-slate-200 px-4 py-4 text-center text-xs text-slate-400 dark:border-slate-800">
          © {new Date().getFullYear()} BenixMS. {t('public.rights')}
        </div>
      </footer>
    </div>
  );
}
