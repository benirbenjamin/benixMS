import { BenixClient, type AuthTokens } from '@benixms/api-client';

const TOKEN_KEY = 'benixms_tokens';

export function loadTokens(): AuthTokens | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as AuthTokens) : null;
  } catch {
    return null;
  }
}

export function saveTokens(tokens: AuthTokens | null) {
  if (tokens) localStorage.setItem(TOKEN_KEY, JSON.stringify(tokens));
  else localStorage.removeItem(TOKEN_KEY);
}

const fallbackUrl =
  import.meta.env.PROD && typeof window !== 'undefined' ? window.location.origin : 'http://localhost:4000';
export const API_URL = (import.meta.env.VITE_API_URL as string | undefined) || fallbackUrl;

export const api = new BenixClient({
  baseUrl: API_URL,
  getTokens: loadTokens,
  onTokens: saveTokens,
  onUnauthorized: () => {
    saveTokens(null);
    if (!window.location.pathname.startsWith('/login')) {
      window.location.assign('/login');
    }
  },
});
