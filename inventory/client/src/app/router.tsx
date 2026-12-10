import { lazy, Suspense, type ComponentType } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router';
import { Skeleton } from '@ui';
import { ChangePasswordPage } from '../features/auth/pages/change-password-page';
import { LoginPage } from '../features/auth/pages/login-page';
import { AreaPage } from '../features/shell/pages/area-page';
import { NotFoundPage } from '../features/shell/pages/status-pages';
import { AREAS, BUILT_AREAS, type AreaKey } from './areas';
import { HomeRedirect, PublicOnly, RequireAuth, RequirePermission, RequireSession } from './guards';
import { ShellLayout } from './shell-layout';

/** Feature pages load on first visit (NFR-8: initial bundle < 250 KB gzip, feature routes lazy). */
function page<M>(load: () => Promise<M>, pick: (m: M) => ComponentType): ComponentType {
  return lazy(() => load().then((m) => ({ default: pick(m) })));
}

const BUILT: Partial<Record<AreaKey, ComponentType>> = {
  customers: page(
    () => import('../features/customers/pages/customers-page'),
    (m) => m.CustomersPage,
  ),
  suppliers: page(
    () => import('../features/suppliers/pages/suppliers-page'),
    (m) => m.SuppliersPage,
  ),
  products: page(
    () => import('../features/catalog/pages/products-page'),
    (m) => m.ProductsPage,
  ),
  categories: page(
    () => import('../features/catalog/pages/categories-page'),
    (m) => m.CategoriesPage,
  ),
  units: page(
    () => import('../features/catalog/pages/units-page'),
    (m) => m.UnitsPage,
  ),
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
        children: [
          { index: true, element: <HomeRedirect /> },
          ...areaRoutes,
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
