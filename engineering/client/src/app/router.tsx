import { lazy, Suspense, type ComponentType } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router';
import { Skeleton } from '@ui';
import { AreaPage } from '../features/shell/pages/area-page';
import { NotFoundPage } from '../features/shell/pages/status-pages';
import { AREAS, BUILT_AREAS, type AreaKey } from './areas';
import type { Permission } from '@shared/permissions';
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
  customerOrders: page(
    () => import('../features/customer-orders/pages'),
    (m) => m.CustomerOrdersPage,
  ),
  challans: page(
    () => import('../features/challans/pages'),
    (m) => m.ChallansPage,
  ),
  invoices: page(
    () => import('../features/eng-invoices/pages'),
    (m) => m.EngInvoicesPage,
  ),
  vendorOrders: page(
    () => import('../features/vendor-orders/pages'),
    (m) => m.VendorOrdersPage,
  ),
  bills: page(
    () => import('../features/bills/pages'),
    (m) => m.BillsPage,
  ),
  payments: page(
    () => import('../features/payments/pages'),
    (m) => m.PaymentsPage,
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
  opening: page(
    () => import('../features/opening/pages/opening-page'),
    (m) => m.OpeningPage,
  ),
  receipts: page(
    () => import('../features/stock-receipts/pages'),
    (m) => m.StockReceiptsPage,
  ),
  adjust: page(
    () => import('../features/stock-adjustments/pages'),
    (m) => m.StockAdjustmentsPage,
  ),
  attendance: page(
    () => import('../features/attendance/pages/attendance-page'),
    (m) => m.AttendancePage,
  ),
  teamAttendance: page(
    () => import('../features/attendance/pages/attendance-page'),
    (m) => m.TeamAttendancePage,
  ),
  me: page(
    () => import('../features/attendance/pages/me-page'),
    (m) => m.MePage,
  ),
  myAttendance: page(
    () => import('../features/attendance/pages/my-attendance-page'),
    (m) => m.MyAttendancePage,
  ),
  dashboard: page(
    () => import('../features/dashboard/pages/dashboard-page'),
    (m) => m.DashboardPage,
  ),
  reports: page(
    () => import('../features/reports/pages/reports-page'),
    (m) => m.ReportsPage,
  ),
  expenses: page(
    () => import('../features/expenses/pages/expenses-page'),
    (m) => m.ExpensesPage,
  ),
  payroll: page(
    () => import('../features/payroll/pages/payroll-page'),
    (m) => m.PayrollPage,
  ),
  leave: page(
    () => import('../features/leave/pages/leave-page'),
    (m) => m.LeavePage,
  ),
  teamLeave: page(
    () => import('../features/leave/pages/leave-page'),
    (m) => m.TeamLeavePage,
  ),
  myLeave: page(
    () => import('../features/leave/pages/my-leave-page'),
    (m) => m.MyLeavePage,
  ),
  leaveTypes: page(
    () => import('../features/leave/pages/leave-types-page'),
    (m) => m.LeaveTypesPage,
  ),
  holidays: page(
    () => import('../features/holidays/pages/holidays-page'),
    (m) => m.HolidaysPage,
  ),
  attendanceRules: page(
    () => import('../features/settings/pages/attendance-settings-page'),
    (m) => m.AttendanceSettingsPage,
  ),
  assets: page(
    () => import('../features/assets/pages/assets-page'),
    (m) => m.AssetsPage,
  ),
  employees: page(
    () => import('../features/employees/pages/employees-page'),
    (m) => m.EmployeesPage,
  ),
  customers: page(
    () => import('../features/customers/pages/customers-page'),
    (m) => m.CustomersPage,
  ),
  suppliers: page(
    () => import('../features/suppliers/pages/suppliers-page'),
    (m) => m.SuppliersPage,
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

/** Pages under an area: a record, or a form for a new one. `new` routes come before `:id`. */
const DETAILS: readonly { path: string; title: string; permission: Permission; Page: ComponentType }[] = [
  {
    path: '/payments/receive',
    title: 'Receive money',
    permission: 'payments.in',
    Page: page(
      () => import('../features/payments/pages'),
      (m) => m.NewReceiptPage,
    ),
  },
  {
    path: '/payments/pay',
    title: 'Pay supplier',
    permission: 'payments.out',
    Page: page(
      () => import('../features/payments/pages'),
      (m) => m.NewPaymentPage,
    ),
  },
  {
    path: '/payroll/:id',
    title: 'Payroll month',
    permission: 'payroll.manage',
    Page: page(
      () => import('../features/payroll/pages/run-page'),
      (m) => m.RunPage,
    ),
  },
  {
    path: '/payments/:id',
    title: 'Payment',
    permission: 'payments.in',
    Page: page(
      () => import('../features/payments/pages'),
      (m) => m.PaymentPage,
    ),
  },
  {
    path: '/purchasing/orders/new',
    title: 'New PO',
    permission: 'eng.manage',
    Page: page(
      () => import('../features/vendor-orders/pages'),
      (m) => m.NewVendorOrderPage,
    ),
  },
  {
    path: '/purchasing/orders/:id/edit',
    title: 'Edit PO',
    permission: 'eng.manage',
    Page: page(
      () => import('../features/vendor-orders/pages'),
      (m) => m.EditVendorOrderPage,
    ),
  },
  {
    path: '/purchasing/orders/:id',
    title: 'PO issued',
    permission: 'eng.manage',
    Page: page(
      () => import('../features/vendor-orders/pages'),
      (m) => m.VendorOrderPage,
    ),
  },
  {
    path: '/purchasing/bills/new',
    title: 'New bill',
    permission: 'eng.manage',
    Page: page(
      () => import('../features/bills/pages'),
      (m) => m.NewBillPage,
    ),
  },
  {
    path: '/purchasing/bills/:id',
    title: 'Bill',
    permission: 'eng.manage',
    Page: page(
      () => import('../features/bills/pages'),
      (m) => m.BillPage,
    ),
  },
  {
    path: '/jobs/invoices/new',
    title: 'New invoice',
    permission: 'eng.manage',
    Page: page(
      () => import('../features/eng-invoices/pages'),
      (m) => m.NewEngInvoicePage,
    ),
  },
  {
    path: '/jobs/invoices/:id',
    title: 'Invoice',
    permission: 'eng.manage',
    Page: page(
      () => import('../features/eng-invoices/pages'),
      (m) => m.EngInvoicePage,
    ),
  },
  {
    path: '/jobs/challans/new',
    title: 'New challan',
    permission: 'eng.manage',
    Page: page(
      () => import('../features/challans/pages'),
      (m) => m.NewChallanPage,
    ),
  },
  {
    path: '/jobs/challans/:id',
    title: 'Challan',
    permission: 'eng.manage',
    Page: page(
      () => import('../features/challans/pages'),
      (m) => m.ChallanPage,
    ),
  },
  {
    path: '/jobs/orders/new',
    title: 'New order',
    permission: 'eng.manage',
    Page: page(
      () => import('../features/customer-orders/pages'),
      (m) => m.NewCustomerOrderPage,
    ),
  },
  {
    path: '/jobs/orders/:id/edit',
    title: 'Edit order',
    permission: 'eng.manage',
    Page: page(
      () => import('../features/customer-orders/pages'),
      (m) => m.EditCustomerOrderPage,
    ),
  },
  {
    path: '/jobs/orders/:id',
    title: 'Order',
    permission: 'eng.manage',
    Page: page(
      () => import('../features/customer-orders/pages'),
      (m) => m.CustomerOrderPage,
    ),
  },
  {
    path: '/stock/products/:id',
    title: 'Product',
    permission: 'stock.manage',
    Page: page(
      () => import('../features/catalog/pages/product-page'),
      (m) => m.ProductPage,
    ),
  },
  {
    path: '/stock/receipts/new',
    title: 'New stock receipt',
    permission: 'stock.manage',
    Page: page(
      () => import('../features/stock-receipts/pages'),
      (m) => m.NewStockReceiptPage,
    ),
  },
  {
    path: '/stock/receipts/:id',
    title: 'Stock receipt',
    permission: 'stock.manage',
    Page: page(
      () => import('../features/stock-receipts/pages'),
      (m) => m.StockReceiptPage,
    ),
  },
  {
    path: '/stock/adjust/new',
    title: 'New stock count',
    permission: 'stock.manage',
    Page: page(
      () => import('../features/stock-adjustments/pages'),
      (m) => m.NewStockAdjustmentPage,
    ),
  },
  {
    path: '/stock/adjust/:id',
    title: 'Stock adjustment',
    permission: 'stock.manage',
    Page: page(
      () => import('../features/stock-adjustments/pages'),
      (m) => m.StockAdjustmentPage,
    ),
  },
  {
    path: '/assets/:id',
    title: 'Asset',
    permission: 'assets.manage',
    Page: page(
      () => import('../features/assets/pages/asset-page'),
      (m) => m.AssetPage,
    ),
  },
  {
    path: '/customers/:id',
    title: 'Customer',
    permission: 'parties.manage',
    Page: page(
      () => import('../features/customers/pages/customer-page'),
      (m) => m.CustomerPage,
    ),
  },
  {
    path: '/suppliers/:id',
    title: 'Supplier',
    permission: 'parties.manage',
    Page: page(
      () => import('../features/suppliers/pages/supplier-page'),
      (m) => m.SupplierPage,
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
