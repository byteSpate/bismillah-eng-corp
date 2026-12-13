import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './payments.controller';

/**
 * Payments (FR-A3-04, FR-A4-06): money receipts IN from customers A M S (`payments.in`), supplier
 * vouchers OUT A M (the controller also checks `payments.out`), void A.
 */
export const paymentsRouter = Router();

paymentsRouter.get('/', authenticate, authorize('payments.in'), validate(c.listInput), c.list);
paymentsRouter.get('/dues', authenticate, authorize('payments.out'), validate(c.duesInput), c.dues);
paymentsRouter.get('/customer-dues', authenticate, authorize('payments.in'), validate(c.customerDuesInput), c.customerDues);
paymentsRouter.get('/:id', authenticate, authorize('payments.in'), validate(c.getInput), c.get);
paymentsRouter.get('/:id/pdf', authenticate, authorize('payments.in'), validate(c.getInput), c.pdf);
paymentsRouter.post('/', authenticate, authorize('payments.in'), validate(c.createInput), idempotency, c.create);
paymentsRouter.post('/:id/void', authenticate, authorize('records.void'), validate(c.voidInput), c.voidOne);
