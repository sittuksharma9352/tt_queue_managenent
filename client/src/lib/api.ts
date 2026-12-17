import axios, { AxiosError, type AxiosRequestConfig } from 'axios';
import type { ApiErrorBody, AuthResponse } from '../types/api';

/**
 * Axios client.
 * - Access token lives only in memory (never localStorage) → not stealable from storage by XSS.
 * - The refresh token is an httpOnly cookie handled by the browser.
 * - On 401 the request is retried once after a single shared refresh call.
 */

const baseURL = `${(import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''}/api`;

export const api = axios.create({ baseURL, withCredentials: true, timeout: 15_000 });

let accessToken: string | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
  tokenListeners.forEach((l) => l(token));
}

export function onAccessTokenChange(listener: (token: string | null) => void): () => void {
  tokenListeners.add(listener);
  return () => tokenListeners.delete(listener);
}

api.interceptors.request.use((config) => {
  if (accessToken) config.headers.set('Authorization', `Bearer ${accessToken}`);
  return config;
});

let refreshing: Promise<AuthResponse | null> | null = null;
let onSessionExpired: (() => void) | null = null;

export function setSessionExpiredHandler(handler: (() => void) | null): void {
  onSessionExpired = handler;
}

/**
 * One refresh at a time, shared by every caller.
 * Resolves null when the server says there is no valid session (401/403).
 * Rejects on network or server errors, so a backend restart is never mistaken for a logout.
 */
export function refreshSession(): Promise<AuthResponse | null> {
  refreshing ??= axios
    .post<AuthResponse>(`${baseURL}/auth/refresh`, null, { withCredentials: true, timeout: 15_000 })
    .then((res) => {
      setAccessToken(res.data.accessToken);
      return res.data;
    })
    .catch((err: unknown) => {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      if (status === 401 || status === 403) {
        setAccessToken(null);
        return null;
      }
      throw err;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

const NO_RETRY = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'];

api.interceptors.response.use(undefined, async (error: AxiosError<ApiErrorBody>) => {
  const original = error.config as (AxiosRequestConfig & { _retried?: boolean }) | undefined;
  const status = error.response?.status;
  const url = original?.url ?? '';
  if (status === 401 && original && !original._retried && !NO_RETRY.some((p) => url.includes(p))) {
    original._retried = true;
    const session = await refreshSession().catch(() => undefined); // offline: keep the session, surface the error
    if (session) return api(original);
    if (session === null) onSessionExpired?.();
  }
  throw error;
});

/** Human-friendly message from any API / network error. */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (axios.isAxiosError(err)) {
    const body = err.response?.data as ApiErrorBody | undefined;
    if (body?.error?.details?.length) return body.error.details.map((d) => d.message).join(' · ');
    if (body?.error?.message) return body.error.message;
    if (err.code === 'ECONNABORTED') return 'The server took too long to respond.';
    if (!err.response) return 'Cannot reach the server. Check your connection.';
  }
  return fallback;
}

export function errorCode(err: unknown): string | null {
  if (axios.isAxiosError(err)) return (err.response?.data as ApiErrorBody | undefined)?.error?.code ?? null;
  return null;
}

/** Field-level validation errors, keyed by field path. */
export function fieldErrors(err: unknown): Record<string, string> {
  if (!axios.isAxiosError(err)) return {};
  const details = (err.response?.data as ApiErrorBody | undefined)?.error?.details ?? [];
  return Object.fromEntries(details.map((d) => [d.path, d.message]));
}
