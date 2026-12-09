import { Router } from 'express';
import { auditRouter } from './modules/audit/audit.routes';
import { authRouter } from './modules/auth/auth.routes';
import { categoriesRouter } from './modules/categories/categories.routes';
import { healthRouter } from './modules/health/health.routes';
import { productsRouter } from './modules/products/products.routes';
import { settingsRouter } from './modules/settings/settings.routes';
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
  return router;
}
