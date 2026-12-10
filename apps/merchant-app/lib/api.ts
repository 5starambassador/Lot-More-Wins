import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { secureStorage } from './secure-storage';

/** The live API (the Super Admin domain). EXPO_PUBLIC_API_URL can point a build at another server. */
const LIVE_API_URL = 'https://superadmin.lotmorewins.com/api';
const LOCALHOST = /\/\/(localhost|127\.0\.0\.1)(?=[:/]|$)/;

/** localhost means "the dev machine": Expo Go reaches it at Metro's LAN IP, the Android emulator at 10.0.2.2. */
const toDeviceUrl = (url: string) => {
  if (!LOCALHOST.test(url)) return url;
  const devHost = Constants.expoConfig?.hostUri?.split(':')[0];
  if (devHost && !/^(localhost|127\.0\.0\.1|10\.0\.2\.2)$/.test(devHost)) return url.replace(LOCALHOST, `//${devHost}`);
  return Platform.OS === 'android' ? url.replace(LOCALHOST, '//10.0.2.2') : url;
};

const BASE_URL = toDeviceUrl(process.env.EXPO_PUBLIC_API_URL || LIVE_API_URL).replace(/\/+$/, '');
export const TOKEN_KEY = 'lmw_merchant_token';

const CLIENT = `merchant-app/${Constants.expoConfig?.version ?? '0'}+${Constants.expoConfig?.android?.versionCode ?? 0}`;

/** An API error with the server's message (safe to show) and code. */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string
  ) {
    super(message);
  }
}

/** Called when the server says the session is no longer valid (set by the auth store). */
let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

/** Codes the server sends (403) for an account the team has rejected or suspended. */
const ACCOUNT_BLOCKED_CODES = new Set(['MERCHANT_REJECTED', 'MERCHANT_SUSPENDED']);
let onAccountBlocked: ((message: string) => void) | null = null;
export const setAccountBlockedHandler = (fn: (message: string) => void) => {
  onAccountBlocked = fn;
};

export async function api<T>(path: string, init: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (Platform.OS !== 'web') headers['X-LMW-Client'] = CLIENT;
  if (init.auth !== false) {
    const token = await secureStorage.getItemAsync(TOKEN_KEY).catch(() => null);
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError('No connection. Please check your internet and try again.', 0, 'NETWORK');
  }

  let json: { success?: boolean; message?: string; code?: string; data?: T } = {};
  try {
    json = await res.json();
  } catch {
    // Non-JSON response (proxy error page etc.)
  }
  if (!res.ok || json.success === false) {
    if (res.status === 401 && init.auth !== false) onUnauthorized?.();
    // Rejected or suspended by the Lot More Wins team: sign out and show the reason on the login page.
    if (res.status === 403 && init.auth !== false && json.code && ACCOUNT_BLOCKED_CODES.has(json.code)) {
      onAccountBlocked?.(json.message || 'Your account can no longer be used. Please contact the Lot More Wins team.');
    }
    throw new ApiError(json.message || 'Something went wrong. Please try again.', res.status, json.code);
  }
  return json.data as T;
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');
