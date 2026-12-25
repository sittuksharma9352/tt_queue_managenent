import { createBrowserRouter, Outlet, RouterProvider } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { GuestRoute, ProtectedRoute } from './components/layout/ProtectedRoute';
import { AuthProvider } from './context/AuthContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { ToastProvider } from './context/ToastContext';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { RegisterPage } from './pages/RegisterPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { ScanPage } from './pages/ScanPage';
import { DisplayPage } from './pages/DisplayPage';
import { QueuePage } from './pages/QueuePage';
import { HistoryPage } from './pages/HistoryPage';
import { ProfilePage } from './pages/ProfilePage';
import { lazy, Suspense, type ReactNode } from 'react';
import { PageLoader } from './components/ui/Spinner';

// Admin code is split into its own chunks: players never download it.
const AdminLayout = lazy(() => import('./components/admin/AdminLayout').then((m) => ({ default: m.AdminLayout })));
const AdminControlPage = lazy(() => import('./pages/admin/AdminControlPage').then((m) => ({ default: m.AdminControlPage })));
const AdminPlayersPage = lazy(() => import('./pages/admin/AdminPlayersPage').then((m) => ({ default: m.AdminPlayersPage })));
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage })));
const AdminActivityPage = lazy(() => import('./pages/admin/AdminActivityPage').then((m) => ({ default: m.AdminActivityPage })));
const AdminAnalyticsPage = lazy(() => import('./pages/admin/AdminAnalyticsPage').then((m) => ({ default: m.AdminAnalyticsPage })));
const page = (node: ReactNode) => <Suspense fallback={<PageLoader />}>{node}</Suspense>;

function Providers() {
  return (
    <ToastProvider>
      <AuthProvider>
        <RealtimeProvider>
          <Outlet />
        </RealtimeProvider>
      </AuthProvider>
    </ToastProvider>
  );
}

const router = createBrowserRouter([
  {
    element: <Providers />,
    children: [
      { path: '/display', element: <DisplayPage /> },
      { path: '/login', element: <GuestRoute><LoginPage /></GuestRoute> },
      { path: '/register', element: <GuestRoute><RegisterPage /></GuestRoute> },
      { path: '/forgot-password', element: <GuestRoute><ForgotPasswordPage /></GuestRoute> },
      { path: '/reset-password', element: <ResetPasswordPage /> },
      {
        element: (
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        ),
        children: [
          { path: '/', element: <DashboardPage /> },
          { path: '/tv', element: <DisplayPage inApp /> },
          { path: '/scan', element: <ScanPage /> },
          { path: '/queue', element: <QueuePage /> },
          { path: '/history', element: <HistoryPage /> },
          { path: '/profile', element: <ProfilePage /> },
          { path: '/players/:id', element: <ProfilePage /> },
          {
            path: '/admin',
            element: (
              <ProtectedRoute role="ADMIN">{page(<AdminLayout />)}</ProtectedRoute>
            ),
            children: [
              { index: true, element: page(<AdminControlPage />) },
              { path: 'players', element: page(<AdminPlayersPage />) },
              { path: 'settings', element: page(<AdminSettingsPage />) },
              { path: 'results', element: page(<HistoryPage admin />) },
              { path: 'activity', element: page(<AdminActivityPage />) },
              { path: 'analytics', element: page(<AdminAnalyticsPage />) },
            ],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
