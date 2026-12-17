import { NavLink, Outlet } from 'react-router';

const TABS = [
  { to: '/admin', label: 'Live control', end: true },
  { to: '/admin/results', label: 'Results', end: false },
  { to: '/admin/players', label: 'Players', end: false },
  { to: '/admin/settings', label: 'Settings & QR', end: false },
  { to: '/admin/activity', label: 'Activity log', end: false },
  { to: '/admin/analytics', label: 'Analytics', end: false },
];

export function AdminLayout() {
  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-semibold tracking-wider text-brand-700 uppercase">Admin</p>
        <nav aria-label="Admin sections" className="-mx-4 mt-1 overflow-x-auto px-4">
          <div className="flex w-max gap-1 rounded-xl bg-gray-200 p-1">
            {TABS.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.end}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap ${isActive ? 'bg-white text-brand-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`
                }
              >
                {t.label}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
      <Outlet />
    </div>
  );
}
