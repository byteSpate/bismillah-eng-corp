import { lazy, Suspense, type ComponentType } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router';
import { Skeleton } from '@ui';
import { AreaPage } from '../features/shell/pages/area-page';
import { NotFoundPage } from '../features/shell/pages/status-pages';
import { AREAS, BUILT_AREAS, type AreaKey } from './areas';
import { HomeRedirect, PublicOnly, RequireAuth, RequirePermission, RequireSession } from './guards';
import { ShellLayout } from './shell-layout';

/** Feature pages load on first visit (NFR-8: initial bundle < 250 KB gzip, feature routes lazy). */
function page<M>(load: () => Promise<M>, pick: (m: M) => ComponentType): ComponentType {
  return lazy(() => load().then((m) => ({ default: pick(m) })));
}

// The auth pages are lazy too: they are the only up-front pages with forms, and
// loading them eagerly put react-hook-form and its resolver in the entry.
const LoginPage = page(
  () => import('../features/auth/pages/login-page'),
  (m) => m.LoginPage,
);
const ChangePasswordPage = page(
  () => import('../features/auth/pages/change-password-page'),
  (m) => m.ChangePasswordPage,
);

const BUILT: Partial<Record<AreaKey, ComponentType>> = {
  company: page(
    () => import('../features/settings/pages/company-settings-page'),
    (m) => m.CompanySettingsPage,
  ),
  users: page(
    () => import('../features/users/pages/users-page'),
    (m) => m.UsersPage,
  ),
  vat: page(
    () => import('../features/settings/pages/vat-settings-page'),
    (m) => m.VatSettingsPage,
  ),
  audit: page(
    () => import('../features/audit/pages/audit-log-page'),
    (m) => m.AuditLogPage,
  ),
};

function PageLoading() {
  return (
    <div className="flex flex-col gap-4" aria-busy>
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

const areaRoutes: RouteObject[] = (Object.keys(AREAS) as AreaKey[]).map((key) => {
  const area = AREAS[key];
  const Page = BUILT_AREAS.includes(key) ? BUILT[key] : undefined;
  return {
    path: area.path,
    handle: { title: area.title },
    element: (
      <RequirePermission permission={area.permission}>
        {Page ? (
          <Suspense fallback={<PageLoading />}>
            <Page />
          </Suspense>
        ) : (
          <AreaPage areaKey={key} />
        )}
      </RequirePermission>
    ),
  };
});

export const router = createBrowserRouter([
  {
    path: '/login',
    element: (
      <PublicOnly>
        <Suspense fallback={null}>
          <LoginPage />
        </Suspense>
      </PublicOnly>
    ),
  },
  {
    path: '/change-password',
    element: (
      <RequireSession>
        <Suspense fallback={null}>
          <ChangePasswordPage />
        </Suspense>
      </RequireSession>
    ),
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <ShellLayout />,
        children: [
          { index: true, element: <HomeRedirect /> },
          ...areaRoutes,
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
