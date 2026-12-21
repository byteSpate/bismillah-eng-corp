import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './dashboard.controller';

/** Engineering dashboard (trd.md §6.4): Admin only (`reports.all`). */
export const dashboardRouter = Router();
dashboardRouter.get('/', authenticate, authorize('reports.all'), validate(c.noInput), c.summary);
