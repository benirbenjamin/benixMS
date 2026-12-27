import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { NavLink, Outlet } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Bot,
  CreditCard,
  HandCoins,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  ReceiptText,
  Settings,
  ShieldCheck,
  Sun,
  Truck,
  UserRound,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { AiAssistant } from './AiAssistant';

const NAV = [
  { to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard, end: true },
  { to: '/pos', labelKey: 'nav.pos', icon: ReceiptText },
  { to: '/inventory', labelKey: 'nav.inventory', icon: Package },
  { to: '/sales', labelKey: 'nav.sales', icon: ReceiptText },
  { to: '/purchases', labelKey: 'nav.purchases', icon: Truck },
  { to: '/customers', labelKey: 'nav.customers', icon: Users },
  { to: '/suppliers', labelKey: 'nav.suppliers', icon: UserRound },
  { to: '/debts', labelKey: 'nav.debts', icon: HandCoins },
  { to: '/expenses', labelKey: 'nav.expenses', icon: Wallet },
  { to: '/reports', labelKey: 'nav.reports', icon: BarChart3 },
  { to: '/notifications', labelKey: 'nav.notifications', icon: Bell },
  { to: '/ai', labelKey: 'nav.ai_assistant', icon: Bot },
  { to: '/subscription', labelKey: 'nav.subscription', icon: CreditCard },
  { to: '/settings', labelKey: 'nav.settings', icon: Settings },
];

export function Layout() {
  const { user, memberships, businessId, business, setBusiness, logout } = useAuth();
  const { t, lang, setLang, languages } = useI18n();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [dark, setDark] = useState(() => localStorage.getItem('benixms_theme') === 'dark');
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('benixms_theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const { data: sub } = useQuery({
    queryKey: ['subscription', businessId],
    queryFn: () => api.getSubscription(businessId!),
    enabled: Boolean(businessId),
  });

  const access = sub?.access;
  const showSubBanner = access && access.state !== 'active';
  const bannerTone = access?.isBlocked
    ? 'bg-red-600 text-white'
    : access?.warningLevel === 'strong'
      ? 'bg-amber-500 text-white'
      : 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200';

  const navItems = [...NAV];
  if (user?.isPlatformAdmin) navItems.push({ to: '/admin', labelKey: 'nav.admin', icon: ShieldCheck });

  return (
    <div className="flex h-full min-h-screen">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 transform border-r border-slate-200 bg-white transition-transform dark:border-slate-800 dark:bg-slate-900 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 font-bold text-white">B</div>
            <span className="text-lg font-bold">BenixMS</span>
          </div>
          <button className="lg:hidden" onClick={() => setSidebarOpen(false)}>
            <X className="h-5 w-5" />
          </button>
        </div>
        <nav className="space-y-1 p-3">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  isActive
                    ? 'bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`
              }
            >
              <item.icon className="h-4 w-4" />
              {t(item.labelKey)}
            </NavLink>
          ))}
        </nav>
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
          <button className="lg:hidden" onClick={() => setSidebarOpen(true)}>
            <Menu className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1">
            {memberships.length > 1 ? (
              <select
                value={businessId ?? ''}
                onChange={(e) => setBusiness(e.target.value)}
                className="input max-w-[220px] py-1.5"
              >
                {memberships.map((m) => (
                  <option key={m.businessId} value={m.businessId}>
                    {m.businessName}
                  </option>
                ))}
              </select>
            ) : (
              <div className="truncate">
                <p className="truncate text-sm font-semibold">{business?.name ?? memberships[0]?.businessName}</p>
                <p className="text-xs text-slate-400">{memberships[0]?.role}</p>
              </div>
            )}
          </div>

          <span
            className={`hidden items-center gap-1 rounded-full px-2 py-1 text-xs sm:inline-flex ${
              online ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-red-100 text-red-700'
            }`}
            title={online ? t('common.online') : t('common.offline')}
          >
            {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          </span>

          <select
            value={lang}
            onChange={(e) => setLang(e.target.value as never)}
            className="input w-auto py-1.5 text-xs"
            aria-label={t('common.language')}
          >
            {languages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.nativeLabel}
              </option>
            ))}
          </select>

          <button
            onClick={() => setDark((d) => !d)}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            title="Theme"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            onClick={() => void logout()}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            title={t('common.logout')}
          >
            <LogOut className="h-4 w-4" />
          </button>
        </header>

        {showSubBanner && (
          <div className={`flex items-center justify-between gap-3 px-4 py-2 text-sm ${bannerTone}`}>
            <span>
              {access?.isBlocked
                ? t('subscription.expired_message')
                : `${access?.message} ${access?.graceDaysLeft ? t('subscription.days_left', { days: access.graceDaysLeft }) : ''}`}
            </span>
            <NavLink to="/subscription" className="whitespace-nowrap font-semibold underline">
              {t('subscription.renew')}
            </NavLink>
          </div>
        )}

        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          <Outlet />
        </main>
      </div>

      {/* Floating AI assistant */}
      {!aiOpen && (
        <button
          onClick={() => setAiOpen(true)}
          className="fixed bottom-5 right-5 z-30 flex h-12 w-12 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg transition hover:bg-brand-700"
          title={t('nav.ai_assistant')}
        >
          <Bot className="h-5 w-5" />
        </button>
      )}
      {aiOpen && (
        <div className="fixed bottom-5 right-5 z-40 flex h-[70vh] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
          <AiAssistant onClose={() => setAiOpen(false)} />
        </div>
      )}
    </div>
  );
}
