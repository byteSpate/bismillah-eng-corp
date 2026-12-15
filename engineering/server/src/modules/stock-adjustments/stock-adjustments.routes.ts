import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './stock-adjustments.controller';

/** Stock adjustment after a count: Admin only (`stock.manage`). */
export const stockAdjustmentsRouter = Router();

stockAdjustmentsRouter.get('/', authenticate, authorize('stock.manage'), validate(c.listInput), c.list);
stockAdjustmentsRouter.get('/:id', authenticate, authorize('stock.manage'), validate(c.getInput), c.get);
stockAdjustmentsRouter.post('/', authenticate, authorize('stock.manage'), validate(c.createInput), idempotency, c.create);
