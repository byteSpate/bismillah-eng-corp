import { lazy, Suspense, type ComponentType } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router';
import type { Permission } from '@shared/permissions';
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
  dashboard: page(
    () => import('../features/dashboard/pages/dashboard-page'),
    (m) => m.DashboardPage,
  ),
  pos: page(
    () => import('../features/sales/pages/pos-page'),
    (m) => m.PosPage,
  ),
  sales: page(
    () => import('../features/sales/pages/sales-page'),
    (m) => m.SalesPage,
  ),
  todaySales: page(
    () => import('../features/sales/pages/sales-page'),
    (m) => m.TodaySalesPage,
  ),
  exchanges: page(
    () => import('../features/exchanges/pages/exchange-pages'),
    (m) => m.ExchangesPage,
  ),
  refunds: page(
    () => import('../features/exchanges/pages/refund-pages'),
    (m) => m.RefundsPage,
  ),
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
  opening: page(
    () => import('../features/opening/pages/opening-page'),
    (m) => m.OpeningPage,
  ),
  purchases: page(
    () => import('../features/purchases/pages/purchases-page'),
    (m) => m.PurchasesPage,
  ),
  adjust: page(
    () => import('../features/stock-adjustments/pages'),
    (m) => m.StockAdjustmentsPage,
  ),
  damage: page(
    () => import('../features/damage/pages/damage-pages'),
    (m) => m.DamagesPage,
  ),
  damageReport: page(
    () => import('../features/damage/pages/damage-pages'),
    (m) => m.ReportDamagePage,
  ),
  supplierReturns: page(
    () => import('../features/supplier-returns/pages/supplier-return-pages'),
    (m) => m.SupplierReturnsPage,
  ),
  lowStock: page(
    () => import('../features/catalog/pages/low-stock-page'),
    (m) => m.LowStockPage,
  ),
  expenses: page(
    () => import('../features/expenses/pages/expenses-page'),
    (m) => m.ExpensesPage,
  ),
  reports: page(
    () => import('../features/reports/pages/reports-page'),
    (m) => m.ReportsPage,
  ),
  dailyReport: page(
    () => import('../features/reports/pages/daily-report-page'),
    (m) => m.DailyReportPage,
  ),
};

/** Detail pages under an area (design-system.md §6): the area's nav link stays highlighted. */
const DETAILS: readonly { path: string; title: string; permission: Permission; Page: ComponentType }[] = [
  {
    path: '/sales/exchanges/new',
    title: 'Return / exchange',
    permission: 'exchanges.create',
    Page: page(
      () => import('../features/exchanges/pages/new-exchange-page'),
      (m) => m.NewExchangePage,
    ),
  },
  {
    path: '/sales/exchanges/:id',
    title: 'Exchange',
    permission: 'exchanges.create',
    Page: page(
      () => import('../features/exchanges/pages/exchange-pages'),
      (m) => m.ExchangePage,
    ),
  },
  {
    path: '/sales/refunds/new',
    title: 'Refund credit',
    permission: 'refunds.request',
    Page: page(
      () => import('../features/exchanges/pages/refund-pages'),
      (m) => m.NewRefundPage,
    ),
  },
  {
    path: '/sales/refunds/:id',
    title: 'Refund',
    permission: 'refunds.request',
    Page: page(
      () => import('../features/exchanges/pages/refund-pages'),
      (m) => m.RefundPage,
    ),
  },
  {
    path: '/sales/:id',
    title: 'Sale',
    permission: 'sales.read',
    Page: page(
      () => import('../features/sales/pages/sale-page'),
      (m) => m.SalePage,
    ),
  },
  {
    path: '/products/:id',
    title: 'Product',
    permission: 'products.write',
    Page: page(
      () => import('../features/catalog/pages/product-page'),
      (m) => m.ProductPage,
    ),
  },
  {
    path: '/customers/receipts',
    title: 'Money receipts',
    permission: 'payments.in',
    Page: page(
      () => import('../features/payments/pages/receipt-pages'),
      (m) => m.ReceiptsPage,
    ),
  },
  {
    path: '/customers/receipts/new',
    title: 'Receive payment',
    permission: 'payments.in',
    Page: page(
      () => import('../features/payments/pages/receipt-pages'),
      (m) => m.NewReceiptPage,
    ),
  },
  {
    path: '/customers/receipts/:id',
    title: 'Money receipt',
    permission: 'payments.in',
    Page: page(
      () => import('../features/payments/pages/receipt-pages'),
      (m) => m.ReceiptPage,
    ),
  },
  {
    path: '/customers/:id',
    title: 'Customer',
    permission: 'sales.read',
    Page: page(
      () => import('../features/customers/pages/customer-page'),
      (m) => m.CustomerPage,
    ),
  },
  {
    path: '/suppliers/:id',
    title: 'Supplier',
    permission: 'purchases.write',
    Page: page(
      () => import('../features/suppliers/pages/supplier-page'),
      (m) => m.SupplierPage,
    ),
  },
  {
    path: '/purchases/new',
    title: 'Record purchase',
    permission: 'purchases.write',
    Page: page(
      () => import('../features/purchases/pages/new-purchase-page'),
      (m) => m.NewPurchasePage,
    ),
  },
  {
    path: '/purchases/pending',
    title: 'Pending products',
    permission: 'purchases.write',
    Page: page(
      () => import('../features/purchases/pages/pending-page'),
      (m) => m.PendingPage,
    ),
  },
  {
    path: '/purchases/payments',
    title: 'Supplier payments',
    permission: 'payments.out',
    Page: page(
      () => import('../features/payments/pages/payments-page'),
      (m) => m.PaymentsPage,
    ),
  },
  {
    path: '/purchases/payments/new',
    title: 'Record payment',
    permission: 'payments.out',
    Page: page(
      () => import('../features/payments/pages/new-payment-page'),
      (m) => m.NewPaymentPage,
    ),
  },
  {
    path: '/purchases/payments/:id',
    title: 'Payment',
    permission: 'payments.out',
    Page: page(
      () => import('../features/payments/pages/payment-page'),
      (m) => m.PaymentPage,
    ),
  },
  {
    path: '/stock/adjust/new',
    title: 'New stock count',
    permission: 'stock.adjust',
    Page: page(
      () => import('../features/stock-adjustments/pages'),
      (m) => m.NewStockAdjustmentPage,
    ),
  },
  {
    path: '/stock/supplier-returns/new',
    title: 'New supplier return',
    permission: 'damage.manage',
    Page: page(
      () => import('../features/supplier-returns/pages/supplier-return-pages'),
      (m) => m.NewSupplierReturnPage,
    ),
  },
  {
    path: '/stock/supplier-returns/:id',
    title: 'Supplier return',
    permission: 'damage.manage',
    Page: page(
      () => import('../features/supplier-returns/pages/supplier-return-pages'),
      (m) => m.SupplierReturnPage,
    ),
  },
  {
    path: '/stock/damage/:id',
    title: 'Damage record',
    permission: 'damage.manage',
    Page: page(
      () => import('../features/damage/pages/damage-pages'),
      (m) => m.DamagePage,
    ),
  },
  {
    path: '/stock/adjust/:id',
    title: 'Stock adjustment',
    permission: 'stock.adjust',
    Page: page(
      () => import('../features/stock-adjustments/pages'),
      (m) => m.StockAdjustmentPage,
    ),
  },
  {
    path: '/purchases/:id',
    title: 'Purchase',
    permission: 'purchases.read',
    Page: page(
      () => import('../features/purchases/pages/purchase-page'),
      (m) => m.PurchasePage,
    ),
  },
];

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
          ...DETAILS.map(({ path, title, permission, Page }) => ({
            path,
            handle: { title },
            element: (
              <RequirePermission permission={permission}>
                <Suspense fallback={<PageLoading />}>
                  <Page />
                </Suspense>
              </RequirePermission>
            ),
          })),
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
