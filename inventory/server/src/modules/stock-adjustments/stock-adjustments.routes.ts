import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './stock-adjustments.controller';

/** Stock adjustment after a count (FR-A7-03): Admin only (`stock.adjust`). */
export const stockAdjustmentsRouter = Router();

stockAdjustmentsRouter.get('/', authenticate, authorize('stock.adjust'), validate(c.listInput), c.list);
stockAdjustmentsRouter.get('/:id', authenticate, authorize('stock.adjust'), validate(c.getInput), c.get);
stockAdjustmentsRouter.post('/', authenticate, authorize('stock.adjust'), validate(c.createInput), idempotency, c.create);
