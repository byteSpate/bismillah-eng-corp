import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './refunds.controller';

/** Cash refunds (FR-A5-04): request and view A M S, approve or reject A (refunds.decide). */
export const refundsRouter = Router();

refundsRouter.get('/', authenticate, authorize('refunds.request'), validate(c.listInput), c.list);
refundsRouter.get('/:id', authenticate, authorize('refunds.request'), validate(c.getInput), c.get);
refundsRouter.post('/', authenticate, authorize('refunds.request'), validate(c.createInput), idempotency, c.create);
refundsRouter.post('/:id/approve', authenticate, authorize('refunds.decide'), validate(c.approveInput), c.approve);
refundsRouter.post('/:id/reject', authenticate, authorize('refunds.decide'), validate(c.rejectInput), c.reject);
