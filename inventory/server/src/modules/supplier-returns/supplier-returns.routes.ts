import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './supplier-returns.controller';

/**
 * Supplier returns (FR-A6-02/03): make, view, print, receive replacements and switch to credit
 * A M (`damage.manage`); void A (`records.void`, before any replacement arrives).
 */
export const supplierReturnsRouter = Router();

supplierReturnsRouter.get('/', authenticate, authorize('damage.manage'), validate(c.listInput), c.list);
supplierReturnsRouter.get('/:id', authenticate, authorize('damage.manage'), validate(c.getInput), c.get);
supplierReturnsRouter.get('/:id/pdf', authenticate, authorize('damage.manage'), validate(c.getInput), c.pdf);
supplierReturnsRouter.post('/', authenticate, authorize('damage.manage'), validate(c.createInput), idempotency, c.create);
supplierReturnsRouter.post('/:id/replacements', authenticate, authorize('damage.manage'), validate(c.settleInput), idempotency, c.replacements);
supplierReturnsRouter.post('/:id/credit', authenticate, authorize('damage.manage'), validate(c.settleInput), idempotency, c.credit);
supplierReturnsRouter.post('/:id/void', authenticate, authorize('records.void'), validate(c.voidInput), c.voidOne);
