import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { UserProfile } from '@benixms/api-client';
import { api, loadTokens, saveTokens } from './api';
import { useI18n } from './i18n';

export interface Membership {
  businessId: string;
  businessName: string;
  role: string;
  customPermissions: string[] | null;
  branchId?: string | null;
}

export interface BusinessInfo {
  id: string;
  name: string;
  currency: string;
  language: string;
  allowNegativeStock: boolean;
  taxRate: number;
  logoUrl?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
}

interface AuthContextValue {
  user: UserProfile | null;
  memberships: Membership[];
  businessId: string | null;
  business: BusinessInfo | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (input: { name: string; email: string; password: string; language: string }) => Promise<void>;
  logout: () => Promise<void>;
  setBusiness: (businessId: string) => void;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const BIZ_KEY = 'benixms_biz';

export function AuthProvider({ children }: { children: ReactNode }) {
  const { setLang } = useI18n();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [business, setBusinessInfo] = useState<BusinessInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const loadBusiness = useCallback(async (id: string) => {
    try {
      const b = (await api.getBusiness(id)) as BusinessInfo;
      setBusinessInfo(b);
    } catch {
      setBusinessInfo(null);
    }
  }, []);

  const loadMe = useCallback(async () => {
    const profile = (await api.me()) as UserProfile & { memberships?: Membership[] };
    setUser(profile);
    const list = profile.memberships ?? [];
    setMemberships(list);
    const stored = localStorage.getItem(BIZ_KEY);
    const chosen = list.find((m) => m.businessId === stored)?.businessId ?? list[0]?.businessId ?? null;
    setBusinessId(chosen);
    if (chosen) {
      localStorage.setItem(BIZ_KEY, chosen);
      await loadBusiness(chosen);
    } else {
      setBusinessInfo(null);
    }
    if (profile.language) {
      // Adopt the account language when the user has not picked one locally.
      if (!localStorage.getItem('benixms_lang')) setLang(profile.language as never);
    }
  }, [loadBusiness, setLang]);

  const reload = useCallback(async () => {
    if (!loadTokens()) return;
    try {
      await loadMe();
    } catch {
      saveTokens(null);
      setUser(null);
    }
  }, [loadMe]);

  useEffect(() => {
    (async () => {
      if (loadTokens()) await reload();
      setLoading(false);
    })();
  }, [reload]);

  const login = useCallback(
    async (email: string, password: string) => {
      await api.login({ email, password });
      await loadMe();
    },
    [loadMe],
  );

  const register = useCallback(
    async (input: { name: string; email: string; password: string; language: string }) => {
      await api.register(input);
      await loadMe();
    },
    [loadMe],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      saveTokens(null);
    }
    setUser(null);
    setMemberships([]);
    setBusinessId(null);
    setBusinessInfo(null);
  }, []);

  const setBusiness = useCallback(
    (id: string) => {
      setBusinessId(id);
      localStorage.setItem(BIZ_KEY, id);
      void loadBusiness(id);
    },
    [loadBusiness],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ user, memberships, businessId, business, loading, login, register, logout, setBusiness, reload }),
    [user, memberships, businessId, business, loading, login, register, logout, setBusiness, reload],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function useBusinessId(): string {
  const { businessId } = useAuth();
  if (!businessId) throw new Error('No active business');
  return businessId;
}
