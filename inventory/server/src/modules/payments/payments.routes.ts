import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './payments.controller';

/** Supplier payments (FR-A3-04): record and view A M (`payments.out`), void A. Payments in come in M2. */
export const paymentsRouter = Router();

paymentsRouter.get('/', authenticate, authorize('payments.out'), validate(c.listInput), c.list);
paymentsRouter.get('/dues', authenticate, authorize('payments.out'), validate(c.duesInput), c.dues);
paymentsRouter.get('/:id', authenticate, authorize('payments.out'), validate(c.getInput), c.get);
paymentsRouter.get('/:id/pdf', authenticate, authorize('payments.out'), validate(c.getInput), c.pdf);
paymentsRouter.post('/', authenticate, authorize('payments.out'), validate(c.createInput), idempotency, c.create);
paymentsRouter.post('/:id/void', authenticate, authorize('records.void'), validate(c.voidInput), c.voidOne);
