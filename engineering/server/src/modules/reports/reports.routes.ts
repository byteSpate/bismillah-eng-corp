import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './reports.controller';

/** Engineering reports (trd.md §6.4): Admin only (`reports.all`). */
export const reportsRouter = Router();
reportsRouter.get(
  '/:name/export',
  authenticate,
  authorize('reports.all'),
  validate(c.exportInput),
  c.download,
);
reportsRouter.get('/:name', authenticate, authorize('reports.all'), validate(c.viewInput), c.view);
