import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { useRealtime } from '../../context/RealtimeContext';
import { Logo } from './Logo';
import { Avatar } from '../ui/PlayerChip';

const NAV = [
  { to: '/', label: 'Home', icon: '🏠', end: true },
  { to: '/tv', label: 'TV', icon: '📺', end: false },
  { to: '/scan', label: 'Scan', icon: '📷', end: false },
  { to: '/history', label: 'Results', icon: '🏆', end: false },
  { to: '/profile', label: 'Profile', icon: '👤', end: false },
];

function LiveDot() {
  const { connected } = useRealtime();
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-accent-200" title={connected ? 'Live updates on' : 'Reconnecting…'}>
      <span className={`size-2 rounded-full ${connected ? 'bg-accent-300 animate-pulse' : 'bg-amber-400'}`} />
      {connected ? 'Live' : 'Reconnecting'}
    </span>
  );
}

export function AppShell() {
  const { user, logout } = useAuth();
  const onTv = useLocation().pathname === '/tv';
  const nav = user?.role === 'ADMIN' ? [...NAV, { to: '/admin', label: 'Admin', icon: '🛠️', end: false }] : NAV;
  return (
    <div className="min-h-dvh pb-20 lg:pb-0">
      <header className="sticky top-0 z-30 bg-brand-900 text-white shadow">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-4">
            <Logo light />
            <LiveDot />
          </div>
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
            {nav.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) => `rounded-lg px-3 py-1.5 text-sm font-medium ${isActive ? 'bg-white/15' : 'hover:bg-white/10'}`}
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            {user && (
              <Link to="/profile" className="hidden items-center gap-2 rounded-lg px-2 py-1 text-sm whitespace-nowrap hover:bg-white/10 lg:inline-flex">
                <Avatar name={user.name} size="sm" highlight />
                {user.name}
              </Link>
            )}
            <button type="button" onClick={() => void logout()} className="hidden rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap hover:bg-white/10 sm:inline-block">
              Log out
            </button>
          </div>
        </div>
      </header>

      <main className={onTv ? '' : 'mx-auto max-w-5xl px-4 py-5'}>
        <Outlet />
      </main>

      {/* Mobile bottom navigation */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        <div className="mx-auto flex max-w-lg justify-around">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) => `flex flex-1 flex-col items-center gap-0.5 py-2 text-xs font-medium ${isActive ? 'text-brand-800' : 'text-gray-500'}`}
            >
              {n.to === '/scan' ? (
                <span className="-mt-6 flex size-14 items-center justify-center rounded-full bg-brand-800 text-2xl shadow-lg ring-4 ring-white" aria-hidden="true">
                  {n.icon}
                </span>
              ) : (
                <span className="text-lg" aria-hidden="true">
                  {n.icon}
                </span>
              )}
              {n.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
