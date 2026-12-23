import { Router } from 'express';
import { auditRouter } from './modules/audit/audit.routes';
import { authRouter } from './modules/auth/auth.routes';
import { categoriesRouter } from './modules/categories/categories.routes';
import { challansRouter } from './modules/challans/challans.routes';
import { billsRouter } from './modules/bills/bills.routes';
import { paymentsRouter } from './modules/payments/payments.routes';
import { assetsRouter } from './modules/assets/assets.routes';
import { employeesRouter } from './modules/employees/employees.routes';
import { holidaysRouter } from './modules/holidays/holidays.routes';
import { attendanceRouter } from './modules/attendance/attendance.routes';
import { payrollRunsRouter, salaryStructuresRouter } from './modules/payroll/payroll.routes';
import { dashboardRouter } from './modules/dashboard/dashboard.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { expenseCategoriesRouter, expensesRouter } from './modules/expenses/expenses.routes';
import {
  leaveBalancesRouter,
  leaveCalendarRouter,
  leaveRequestsRouter,
  leaveTypesRouter,
} from './modules/leave/leave.routes';
import { engInvoicesRouter } from './modules/eng-invoices/eng-invoices.routes';
import { customerOrdersRouter } from './modules/customer-orders/customer-orders.routes';
import { customersRouter } from './modules/customers/customers.routes';
import { filesRouter } from './modules/files/files.routes';
import { healthRouter } from './modules/health/health.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { openingRouter } from './modules/opening/opening.routes';
import { productsRouter } from './modules/products/products.routes';
import { settingsRouter } from './modules/settings/settings.routes';
import { stockAdjustmentsRouter } from './modules/stock-adjustments/stock-adjustments.routes';
import { stockReceiptsRouter } from './modules/stock-receipts/stock-receipts.routes';
import { suppliersRouter } from './modules/suppliers/suppliers.routes';
import { unitsRouter } from './modules/units/units.routes';
import { usersRouter } from './modules/users/users.routes';
import { vendorOrdersRouter } from './modules/vendor-orders/vendor-orders.routes';

/** Mounts every module router, one line each. */
export function apiRouter(): Router {
  const router = Router();
  router.use('/health', healthRouter);
  router.use('/auth', authRouter);
  router.use('/users', usersRouter);
  router.use('/notifications', notificationsRouter);
  router.use('/settings', settingsRouter);
  router.use('/audit-logs', auditRouter);
  router.use('/categories', categoriesRouter);
  router.use('/units', unitsRouter);
  router.use('/products', productsRouter);
  router.use('/opening', openingRouter);
  router.use('/stock-receipts', stockReceiptsRouter);
  router.use('/stock-adjustments', stockAdjustmentsRouter);
  router.use('/customers', customersRouter);
  router.use('/suppliers', suppliersRouter);
  router.use('/customer-orders', customerOrdersRouter);
  router.use('/challans', challansRouter);
  router.use('/eng-invoices', engInvoicesRouter);
  router.use('/vendor-orders', vendorOrdersRouter);
  router.use('/bills', billsRouter);
  router.use('/payments', paymentsRouter);
  router.use('/employees', employeesRouter);
  router.use('/assets', assetsRouter);
  router.use('/holidays', holidaysRouter);
  router.use('/attendance', attendanceRouter);
  router.use('/leave-types', leaveTypesRouter);
  router.use('/leave-balances', leaveBalancesRouter);
  router.use('/leave-requests', leaveRequestsRouter);
  router.use('/leave-calendar', leaveCalendarRouter);
  router.use('/salary-structures', salaryStructuresRouter);
  router.use('/payroll-runs', payrollRunsRouter);
  router.use('/expense-categories', expenseCategoriesRouter);
  router.use('/expenses', expensesRouter);
  router.use('/dashboard', dashboardRouter);
  router.use('/reports', reportsRouter);
  router.use('/files', filesRouter);
  return router;
}
