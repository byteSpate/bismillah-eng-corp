import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './reports.controller';

/**
 * Inventory reports (trd.md §6.4). The Daily report is every role's (`reports.daily`, owner
 * 2026-12-22); the others are Admin's and Manager's (`reports.all`).
 */
export const reportsRouter = Router();
reportsRouter.get(
  '/daily/export',
  authenticate,
  authorize('reports.daily'),
  validate(c.dailyExportInput),
  c.dailyDownload,
);
reportsRouter.get('/daily', authenticate, authorize('reports.daily'), validate(c.dailyInput), c.daily);
reportsRouter.get(
  '/:name/export',
  authenticate,
  authorize('reports.all'),
  validate(c.exportInput),
  c.download,
);
reportsRouter.get('/:name', authenticate, authorize('reports.all'), validate(c.viewInput), c.view);
