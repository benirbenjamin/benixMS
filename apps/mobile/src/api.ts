import * as SecureStore from 'expo-secure-store';
import { BenixClient, type AuthTokens } from '@benixms/api-client';

const TOKEN_KEY = 'benixms_tokens';

let cached: AuthTokens | null = null;

export async function loadTokens(): Promise<AuthTokens | null> {
  if (cached) return cached;
  try {
    const raw = await SecureStore.getItemAsync(TOKEN_KEY);
    cached = raw ? (JSON.parse(raw) as AuthTokens) : null;
  } catch {
    cached = null;
  }
  return cached;
}

export async function saveTokens(tokens: AuthTokens | null): Promise<void> {
  cached = tokens;
  try {
    if (tokens) await SecureStore.setItemAsync(TOKEN_KEY, JSON.stringify(tokens));
    else await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch {
    // ignore storage errors on unsupported platforms
  }
}

declare const process: { env: Record<string, string | undefined> };

// Set EXPO_PUBLIC_API_URL at build time to point at your deployed backend.
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'https://ms.benix.space';

export const api = new BenixClient({
  baseUrl: API_URL,
  getTokens: () => cached,
  onTokens: (t) => {
    void saveTokens(t);
  },
});
