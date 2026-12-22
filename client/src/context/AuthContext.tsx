import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, refreshSession, setAccessToken, setSessionExpiredHandler } from '../lib/api';
import type { AuthResponse, User } from '../types/api';

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

export interface RegisterInput {
  name: string;
  email?: string;
  phone?: string;
  password: string;
}

interface AuthApi {
  status: AuthStatus;
  /** True while the initial session check cannot reach the server (it keeps retrying). */
  offline: boolean;
  user: User | null;
  login: (identifier: string, password: string) => Promise<User>;
  register: (input: RegisterInput) => Promise<User>;
  resetPassword: (token: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  reloadUser: () => Promise<void>;
}

const AuthContext = createContext<AuthApi | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [offline, setOffline] = useState(false);

  const applySession = useCallback((session: AuthResponse | null) => {
    setOffline(false);
    if (session) {
      setAccessToken(session.accessToken);
      setUser(session.user);
      setStatus('authenticated');
    } else {
      setAccessToken(null);
      setUser(null);
      setStatus('anonymous');
    }
  }, []);

  // Restore the session from the httpOnly refresh cookie on page load. If the server is
  // unreachable, keep retrying (with backoff) instead of treating the user as logged out.
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const attempt = (n: number) => {
      refreshSession()
        .then((session) => {
          if (!cancelled) applySession(session);
        })
        .catch(() => {
          if (cancelled) return;
          setOffline(true);
          timer = window.setTimeout(() => attempt(n + 1), Math.min(10_000, 1000 * 2 ** n));
        });
    };
    attempt(0);
    setSessionExpiredHandler(() => applySession(null));
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setSessionExpiredHandler(null);
    };
  }, [applySession]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const { data } = await api.post<AuthResponse>('/auth/login', { identifier, password });
      applySession(data);
      return data.user;
    },
    [applySession],
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      const { data } = await api.post<AuthResponse>('/auth/register', input);
      applySession(data);
      return data.user;
    },
    [applySession],
  );

  const resetPassword = useCallback(
    async (token: string, password: string) => {
      const { data } = await api.post<AuthResponse>('/auth/reset-password', { token, password });
      applySession(data);
      return data.user;
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      applySession(null);
    }
  }, [applySession]);

  const reloadUser = useCallback(async () => {
    const { data } = await api.get<{ user: User }>('/auth/me');
    setUser(data.user);
  }, []);

  const value = useMemo(() => ({ status, offline, user, login, register, resetPassword, logout, reloadUser }), [status, offline, user, login, register, resetPassword, logout, reloadUser]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
