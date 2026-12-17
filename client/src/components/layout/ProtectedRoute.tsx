import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import type { Role } from '../../types/api';
import { PageLoader } from '../ui/Spinner';

/** Sends anonymous visitors to /login and brings them back afterwards (incl. ?t= QR tokens). */
export function ProtectedRoute({ children, role }: { children: ReactNode; role?: Role }) {
  const { status, user, offline } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <PageLoader label={offline ? 'Cannot reach the server – retrying…' : 'Restoring your session…'} />;
  if (status === 'anonymous') {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  if (role && user?.role !== role) return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** Login / register pages: logged-in users go straight to where they were heading. */
export function GuestRoute({ children }: { children: ReactNode }) {
  const { status, offline } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <PageLoader label={offline ? 'Cannot reach the server – retrying…' : undefined} />;
  if (status === 'authenticated') {
    const next = new URLSearchParams(location.search).get('next');
    return <Navigate to={safeNext(next)} replace />;
  }
  return <>{children}</>;
}

/** Only allow same-site relative paths as redirect targets (no open redirects). */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return '/';
  return next;
}
