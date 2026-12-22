import { Router } from 'express';
import { auditRouter } from './modules/audit/audit.routes';
import { authRouter } from './modules/auth/auth.routes';
import { categoriesRouter } from './modules/categories/categories.routes';
import { customersRouter } from './modules/customers/customers.routes';
import { healthRouter } from './modules/health/health.routes';
import { openingRouter } from './modules/opening/opening.routes';
import { paymentsRouter } from './modules/payments/payments.routes';
import { productsRouter } from './modules/products/products.routes';
import { purchasesRouter } from './modules/purchases/purchases.routes';
import { salesRouter } from './modules/sales/sales.routes';
import { exchangesRouter } from './modules/exchanges/exchanges.routes';
import { refundsRouter } from './modules/refunds/refunds.routes';
import { damagesRouter } from './modules/damages/damages.routes';
import { expenseCategoriesRouter, expensesRouter } from './modules/expenses/expenses.routes';
import { supplierReturnsRouter } from './modules/supplier-returns/supplier-returns.routes';
import { stockAdjustmentsRouter } from './modules/stock-adjustments/stock-adjustments.routes';
import { settingsRouter } from './modules/settings/settings.routes';
import { suppliersRouter } from './modules/suppliers/suppliers.routes';
import { unitsRouter } from './modules/units/units.routes';
import { usersRouter } from './modules/users/users.routes';

/** Mounts every module router, one line each. */
export function apiRouter(): Router {
  const router = Router();
  router.use('/health', healthRouter);
  router.use('/auth', authRouter);
  router.use('/users', usersRouter);
  router.use('/settings', settingsRouter);
  router.use('/audit-logs', auditRouter);
  router.use('/categories', categoriesRouter);
  router.use('/units', unitsRouter);
  router.use('/products', productsRouter);
  router.use('/customers', customersRouter);
  router.use('/suppliers', suppliersRouter);
  router.use('/opening', openingRouter);
  router.use('/purchases', purchasesRouter);
  router.use('/sales', salesRouter);
  router.use('/damages', damagesRouter);
  router.use('/supplier-returns', supplierReturnsRouter);
  router.use('/exchanges', exchangesRouter);
  router.use('/refunds', refundsRouter);
  router.use('/payments', paymentsRouter);
  router.use('/stock-adjustments', stockAdjustmentsRouter);
  router.use('/expense-categories', expenseCategoriesRouter);
  router.use('/expenses', expensesRouter);
  return router;
}
