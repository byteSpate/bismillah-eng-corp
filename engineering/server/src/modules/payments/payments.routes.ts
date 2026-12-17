import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './payments.controller';

/**
 * Engineering payments (trd.md §6.4): money in `payments.in`, money out also `payments.out`
 * (checked by direction in the controller), void `records.void`. Admin only.
 */
export const paymentsRouter = Router();

paymentsRouter.get('/', authenticate, authorize('payments.in'), validate(c.listInput), c.list);
paymentsRouter.get('/dues', authenticate, authorize('payments.out'), validate(c.duesInput), c.dues);
paymentsRouter.get('/customer-dues', authenticate, authorize('payments.in'), validate(c.customerDuesInput), c.customerDues);
paymentsRouter.get('/:id/pdf', authenticate, authorize('payments.in'), validate(c.getInput), c.pdf);
paymentsRouter.get('/:id', authenticate, authorize('payments.in'), validate(c.getInput), c.get);
paymentsRouter.post('/', authenticate, authorize('payments.in'), validate(c.createInput), idempotency, c.create);
paymentsRouter.post('/:id/void', authenticate, authorize('records.void'), validate(c.voidInput), c.voidOne);
