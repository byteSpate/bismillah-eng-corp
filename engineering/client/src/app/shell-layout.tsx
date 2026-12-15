import { useMatches, useNavigate, Outlet } from 'react-router';
import { ROLE_LABELS } from '@shared/enums';
import { AppShell, toast } from '@ui';
import { useAuth } from '../features/auth/auth-provider';
import { NAV } from './areas';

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
