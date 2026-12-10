import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './purchases.controller';

/** Purchases (FR-A3-02…04): view A M S, record and receive A M, void A. */
export const purchasesRouter = Router();

purchasesRouter.get('/', authenticate, authorize('purchases.read'), validate(c.listInput), c.list);
purchasesRouter.get('/pending', authenticate, authorize('purchases.write'), validate(c.pendingInput), c.pending);
purchasesRouter.get('/:id', authenticate, authorize('purchases.read'), validate(c.getInput), c.get);
purchasesRouter.get('/:id/pdf', authenticate, authorize('purchases.read'), validate(c.getInput), c.pdf);
purchasesRouter.post('/', authenticate, authorize('purchases.write'), validate(c.createInput), idempotency, c.create);
purchasesRouter.post('/:id/receipts', authenticate, authorize('purchases.write'), validate(c.receiveInput), idempotency, c.receive);
purchasesRouter.post('/:id/void', authenticate, authorize('records.void'), validate(c.voidInput), c.voidOne);
