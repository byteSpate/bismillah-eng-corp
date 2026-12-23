import { lazy, Suspense } from 'react';
import { useMatches, useNavigate, Outlet } from 'react-router';
import { ROLE_LABELS } from '@shared/enums';
import { AppShell, toast } from '@ui';
import { useAuth } from '../features/auth/auth-provider';
import { NAV } from './areas';

// Lazy: its popover would add 10 KB gzip to the first load (NFR-8). The page doesn't wait for it.
const NotificationBell = lazy(() =>
  import('../features/notifications/components/notification-bell').then((m) => ({ default: m.NotificationBell })),
);

function titleOf(handle: unknown): string | undefined {
  if (typeof handle === 'object' && handle !== null && 'title' in handle && typeof handle.title === 'string') {
    return handle.title;
  }
  return undefined;
}

export function ShellLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const matches = useMatches();
  if (!user) return null;
  const title = matches.map((m) => titleOf(m.handle)).findLast((t) => t !== undefined) ?? '';

  return (
    <AppShell
      appName="Bismillah Engineering"
      nav={NAV[user.role]}
      title={title}
      user={{ name: user.name, roleLabel: ROLE_LABELS[user.role] }}
      notifications={
        <Suspense fallback={<span className="size-9 shrink-0" />}>
          <NotificationBell />
        </Suspense>
      }
      onChangePassword={() => void navigate('/change-password')}
      onLogout={() => {
        logout()
          .then(() => navigate('/login', { replace: true }))
          .catch(() => toast.error("Couldn't log out. Try again."));
      }}
    >
      <Outlet />
    </AppShell>
  );
}
