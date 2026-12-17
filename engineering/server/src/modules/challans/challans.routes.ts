import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './challans.controller';

/** Challans (trd.md §6.4): Admin only (`eng.manage`); void needs `records.void`. */
export const challansRouter = Router();

challansRouter.get('/', authenticate, authorize('eng.manage'), validate(c.listInput), c.list);
challansRouter.get('/:id/pdf', authenticate, authorize('eng.manage'), validate(c.getInput), c.pdf);
challansRouter.get('/:id', authenticate, authorize('eng.manage'), validate(c.getInput), c.get);
challansRouter.post('/', authenticate, authorize('eng.manage'), validate(c.createInput), idempotency, c.create);
challansRouter.post('/:id/void', authenticate, authorize('records.void'), validate(c.voidInput), c.voidOne);
