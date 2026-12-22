import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './dashboard.controller';

/** Inventory dashboard (trd.md §6.4): `reports.daily` sees today's figures, `reports.all` the rest too. */
export const dashboardRouter = Router();
dashboardRouter.get('/', authenticate, authorize('reports.daily'), validate(c.noInput), c.summary);
