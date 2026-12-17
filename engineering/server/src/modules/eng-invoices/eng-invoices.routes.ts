import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './eng-invoices.controller';

/** Engineering invoices (trd.md §6.4): Admin only (`eng.manage`); void needs `records.void`. */
export const engInvoicesRouter = Router();

engInvoicesRouter.get('/', authenticate, authorize('eng.manage'), validate(c.listInput), c.list);
engInvoicesRouter.get('/:id/pdf', authenticate, authorize('eng.manage'), validate(c.getInput), c.pdf);
engInvoicesRouter.get('/:id', authenticate, authorize('eng.manage'), validate(c.getInput), c.get);
engInvoicesRouter.post('/', authenticate, authorize('eng.manage'), validate(c.createInput), idempotency, c.create);
engInvoicesRouter.post('/:id/void', authenticate, authorize('records.void'), validate(c.voidInput), c.voidOne);
