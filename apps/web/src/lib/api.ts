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

function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { __TAURI_INTERNALS__?: unknown; __TAURI__?: unknown };
  return Boolean(
    w.__TAURI_INTERNALS__ ||
      w.__TAURI__ ||
      window.location.hostname === 'tauri.localhost' ||
      window.location.protocol === 'tauri:',
  );
}

// Desktop (Tauri) serves the app from tauri.localhost, which is NOT the API.
// Always point desktop builds at the public API unless VITE_API_URL overrides it.
const PRODUCTION_API_URL = 'https://ms.benix.space';
const fallbackUrl =
  typeof window === 'undefined'
    ? PRODUCTION_API_URL
    : isTauriRuntime() && import.meta.env.PROD
      ? PRODUCTION_API_URL
      : import.meta.env.PROD
        ? window.location.origin
        : 'http://localhost:4000';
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
