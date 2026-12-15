import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './stock-receipts.controller';

/** Stock receipts (trd.md §6.4): Admin only (`stock.manage`); void needs `records.void`. */
export const stockReceiptsRouter = Router();

stockReceiptsRouter.get('/', authenticate, authorize('stock.manage'), validate(c.listInput), c.list);
stockReceiptsRouter.get('/:id/pdf', authenticate, authorize('stock.manage'), validate(c.getInput), c.pdf);
stockReceiptsRouter.get('/:id', authenticate, authorize('stock.manage'), validate(c.getInput), c.get);
stockReceiptsRouter.post('/', authenticate, authorize('stock.manage'), validate(c.createInput), idempotency, c.create);
stockReceiptsRouter.post('/:id/void', authenticate, authorize('records.void'), validate(c.voidInput), c.voidOne);
