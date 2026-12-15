import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './exchanges.controller';

/** Exchanges (FR-A5-01…03, 05): make and view A M S (staff: today's only), void A. */
export const exchangesRouter = Router();

exchangesRouter.get('/', authenticate, authorize('exchanges.create'), validate(c.listInput), c.list);
exchangesRouter.get('/returnable', authenticate, authorize('exchanges.create'), validate(c.returnableInput), c.returnable);
exchangesRouter.get('/:id', authenticate, authorize('exchanges.create'), validate(c.getInput), c.get);
exchangesRouter.get('/:id/pdf', authenticate, authorize('exchanges.create'), validate(c.getInput), c.pdf);
exchangesRouter.post('/', authenticate, authorize('exchanges.create'), validate(c.createInput), idempotency, c.create);
exchangesRouter.post('/:id/void', authenticate, authorize('records.void'), validate(c.voidInput), c.voidOne);
