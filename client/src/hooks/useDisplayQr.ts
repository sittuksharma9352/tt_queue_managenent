import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { api } from '../lib/api';

export interface DisplayQr {
  mode: 'ROTATING' | 'STATIC' | 'BOTH';
  url: string;
  dataUrl: string;
  expiresAt: string | null;
  rotationSeconds: number | null;
  serverTime: string;
}

type QrState =
  | { status: 'missing-key' }
  | { status: 'loading' }
  | { status: 'invalid-key' }
  | { status: 'ready'; qr: DisplayQr; /** local clock time at which the code expires */ expiresAtLocal: number | null; error: boolean };

/**
 * Keeps the join QR fresh on the TV. The next code is fetched just after the current one expires
 * (the server still accepts the previous window, so phones mid-scan are fine). Local clock drift
 * is corrected using the server time returned with each code. Network errors retry with backoff
 * and keep showing the last code.
 */
export function useDisplayQr(key: string | null, endpoint = '/public/qr'): QrState {
  // A custom endpoint (the controller's) authenticates by login, so it needs no display key.
  const needsKey = endpoint === '/public/qr';
  const [state, setState] = useState<QrState>(key || !needsKey ? { status: 'loading' } : { status: 'missing-key' });
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (needsKey && !key) {
      setState({ status: 'missing-key' });
      return;
    }
    let cancelled = false;
    let failures = 0;
    const load = async () => {
      try {
        const { data } = await api.get<DisplayQr>(endpoint, needsKey ? { params: { key } } : undefined);
        if (cancelled) return;
        failures = 0;
        const offset = Date.now() - new Date(data.serverTime).getTime();
        const expiresAtLocal = data.expiresAt ? new Date(data.expiresAt).getTime() + offset : null;
        setState({ status: 'ready', qr: data, expiresAtLocal, error: false });
        // Rotating: refresh right after expiry. Static: re-check every 5 minutes (mode may change).
        const wait = expiresAtLocal ? Math.max(500, expiresAtLocal - Date.now() + 300) : 5 * 60_000;
        timer.current = window.setTimeout(() => void load(), wait);
      } catch (err) {
        if (cancelled) return;
        if (axios.isAxiosError(err) && err.response?.status === 403) {
          setState({ status: 'invalid-key' });
          timer.current = window.setTimeout(() => void load(), 60_000); // key may be fixed by an admin
          return;
        }
        failures++;
        setState((s) => (s.status === 'ready' ? { ...s, error: true } : s));
        timer.current = window.setTimeout(() => void load(), Math.min(30_000, 1000 * 2 ** failures));
      }
    };
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer.current);
    };
  }, [key, endpoint, needsKey]);

  return state;
}
