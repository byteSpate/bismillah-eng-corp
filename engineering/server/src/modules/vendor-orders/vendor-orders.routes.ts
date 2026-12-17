import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './vendor-orders.controller';

/** PO issued (trd.md §6.4): Admin only (`eng.manage`). */
export const vendorOrdersRouter = Router();
const admin = [authenticate, authorize('eng.manage')];

vendorOrdersRouter.get('/', ...admin, validate(c.listInput), c.list);
vendorOrdersRouter.post('/', ...admin, validate(c.createInput), idempotency, c.create);
vendorOrdersRouter.get('/:id/pdf', ...admin, validate(c.getInput), c.pdf);
vendorOrdersRouter.get('/:id', ...admin, validate(c.getInput), c.get);
vendorOrdersRouter.patch('/:id', ...admin, validate(c.updateInput), c.update);
vendorOrdersRouter.post('/:id/issue', ...admin, validate(c.getInput), c.issue);
vendorOrdersRouter.post('/:id/cancel', ...admin, validate(c.cancelInput), c.cancel);
