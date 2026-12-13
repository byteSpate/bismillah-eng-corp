import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './sales.controller';

/** Sales (FR-A4-01…07): make and view A M S (staff: today only), void A. */
export const salesRouter = Router();

salesRouter.get('/', authenticate, authorize('sales.read'), validate(c.listInput), c.list);
salesRouter.get('/today-summary', authenticate, authorize('sales.read'), validate(c.noInput), c.todaySummary);
salesRouter.get('/pos-config', authenticate, authorize('sales.create'), validate(c.noInput), c.posConfig);
salesRouter.get('/:id', authenticate, authorize('sales.read'), validate(c.getInput), c.get);
salesRouter.get('/:id/pdf', authenticate, authorize('sales.read'), validate(c.getInput), c.pdf);
salesRouter.post('/', authenticate, authorize('sales.create'), validate(c.createInput), idempotency, c.create);
salesRouter.post('/:id/void', authenticate, authorize('records.void'), validate(c.voidInput), c.voidOne);
