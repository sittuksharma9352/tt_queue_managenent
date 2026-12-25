import { alertPlayer } from '../lib/alert';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Socket } from 'socket.io-client';
import { refreshSession } from '../lib/api';
import { createSocket } from '../lib/socket';
import { useAuth } from './AuthContext';
import { useToast, type ToastTone } from './ToastContext';

type Handler = (payload: any) => void;

interface RealtimeApi {
  connected: boolean;
  /** Subscribe to server events; returns an unsubscribe function. */
  subscribe: (events: readonly string[], handler: Handler) => () => void;
  /** Increments on every (re)connect so data hooks can refetch after a network drop. */
  connectionEpoch: number;
}

const RealtimeContext = createContext<RealtimeApi | null>(null);

const NOTIFICATION_TONE: Record<string, ToastTone> = {
  MATCH_READY: 'success',
  NO_SHOW: 'error',
  REMOVED: 'error',
  ADMIN_ACTION_REQUIRED: 'warning',
};

/**
 * One socket per logged-in tab (anonymous visitors get a public socket). Events are hints only:
 * pages refetch from the REST API when they arrive, so the server stays the source of truth.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { status, user, logout } = useAuth();
  const toast = useToast();
  const socketRef = useRef<Socket | null>(null);
  const handlers = useRef(new Map<string, Set<Handler>>());
  const [connected, setConnected] = useState(false);
  const [connectionEpoch, setEpoch] = useState(0);

  useEffect(() => {
    if (status === 'loading') return;
    const socket = createSocket({ anonymous: status !== 'authenticated' });
    socketRef.current = socket;

    socket.onAny((event: string, payload: unknown) => {
      handlers.current.get(event)?.forEach((h) => h(payload));
    });
    socket.on('connect', () => {
      setConnected(true);
      setEpoch((e) => e + 1);
    });
    socket.on('disconnect', () => setConnected(false));

    // Expired or revoked token: refresh once and reconnect, or end the session.
    const reauth = async () => {
      try {
        const session = await refreshSession();
        if (session) socket.connect();
        else void logout();
      } catch {
        window.setTimeout(() => void reauth(), 5000); // server unreachable: try again shortly
      }
    };
    socket.on('connect_error', (err) => {
      if (err.message === 'UNAUTHORIZED' && status === 'authenticated') void reauth();
    });
    socket.on('auth:revoked', (payload: { reason?: string }) => {
      if (payload?.reason === 'ACCOUNT_SUSPENDED') {
        toast.show('Your account has been suspended.', 'error');
        void logout();
      } else {
        void reauth();
      }
    });
    socket.on('player:notification', (n: { message: string; kind?: string }) => {
      toast.show(n.message, NOTIFICATION_TONE[n.kind ?? ''] ?? 'info', n.kind === 'MATCH_READY' ? 10_000 : 6000);
      if (n.kind === 'MATCH_READY') alertPlayer("It's your turn – go to the table!");
      if (n.kind === 'PARTNER_REQUEST') alertPlayer(n.message);
    });

    socket.connect();
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
      setConnected(false);
    };
    // Reconnect whenever the identity changes (login / logout / role change).
  }, [status, user?.id, user?.role, logout, toast]);

  const subscribe = useCallback((events: readonly string[], handler: Handler) => {
    for (const e of events) {
      if (!handlers.current.has(e)) handlers.current.set(e, new Set());
      handlers.current.get(e)!.add(handler);
    }
    return () => {
      for (const e of events) handlers.current.get(e)?.delete(handler);
    };
  }, []);

  const value = useMemo(() => ({ connected, subscribe, connectionEpoch }), [connected, subscribe, connectionEpoch]);
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeApi {
  const ctx = useContext(RealtimeContext);
  if (!ctx) throw new Error('useRealtime must be used inside RealtimeProvider');
  return ctx;
}
