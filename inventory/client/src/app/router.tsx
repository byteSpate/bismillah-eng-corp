import { createBrowserRouter, type RouteObject } from 'react-router';
import { AuditLogPage } from '../features/audit/pages/audit-log-page';
import { ChangePasswordPage } from '../features/auth/pages/change-password-page';
import { LoginPage } from '../features/auth/pages/login-page';
import { CompanySettingsPage } from '../features/settings/pages/company-settings-page';
import { VatSettingsPage } from '../features/settings/pages/vat-settings-page';
import { AreaPage } from '../features/shell/pages/area-page';
import { NotFoundPage } from '../features/shell/pages/status-pages';
import { UsersPage } from '../features/users/pages/users-page';
import { AREAS, BUILT_AREAS, type AreaKey } from './areas';
import { HomeRedirect, PublicOnly, RequireAuth, RequirePermission, RequireSession } from './guards';
import { ShellLayout } from './shell-layout';

const BUILT: Partial<Record<AreaKey, () => React.ReactNode>> = {
  company: () => <CompanySettingsPage />,
  users: () => <UsersPage />,
  vat: () => <VatSettingsPage />,
  audit: () => <AuditLogPage />,
};

const areaRoutes: RouteObject[] = (Object.keys(AREAS) as AreaKey[]).map((key) => {
  const area = AREAS[key];
  const page = BUILT_AREAS.includes(key) ? BUILT[key] : undefined;
  return {
    path: area.path,
    handle: { title: area.title },
    element: <RequirePermission permission={area.permission}>{page ? page() : <AreaPage areaKey={key} />}</RequirePermission>,
  };
});

export const router = createBrowserRouter([
  {
    path: '/login',
    element: (
      <PublicOnly>
        <LoginPage />
      </PublicOnly>
    ),
  },
  {
    path: '/change-password',
    element: (
      <RequireSession>
        <ChangePasswordPage />
      </RequireSession>
    ),
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <ShellLayout />,
        children: [{ index: true, element: <HomeRedirect /> }, ...areaRoutes, { path: '*', element: <NotFoundPage /> }],
      },
    ],
  },
]);
