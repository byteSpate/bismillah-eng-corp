import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import type { Permission } from '@shared/permissions';
import { Skeleton } from '@ui';
import { useAuth } from '../features/auth/auth-provider';
import { ForbiddenPage } from '../features/shell/pages/status-pages';
import { HOME } from './areas';

function FullPageLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6" aria-busy>
      <Skeleton className="h-8 w-48" />
    </div>
  );
}

/** Logged in, and the temporary password already changed. */
export function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageLoading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.mustChangePassword) return <Navigate to="/change-password" replace />;
  return <Outlet />;
}

/** Logged in, even with a temporary password (the change-password page itself). */
export function RequireSession({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <FullPageLoading />;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export function PublicOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <FullPageLoading />;
  if (user) return <Navigate to={user.mustChangePassword ? '/change-password' : HOME[user.role]} replace />;
  return children;
}

/** Hides a page from roles without the permission. The API refuses them anyway (403). */
export function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { can } = useAuth();
  return can(permission) ? children : <ForbiddenPage />;
}

export function HomeRedirect() {
  const { user } = useAuth();
  return <Navigate to={user ? HOME[user.role] : '/login'} replace />;
}
