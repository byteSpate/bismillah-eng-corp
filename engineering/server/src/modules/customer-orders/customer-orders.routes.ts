import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { uploadOne } from '../../middlewares/upload';
import { validate } from '../../middlewares/validate';
import * as c from './customer-orders.controller';

/** PO received and direct jobs (trd.md §6.4 Engineering): Admin only (`eng.manage`). */
export const customerOrdersRouter = Router();
const admin = [authenticate, authorize('eng.manage')];

customerOrdersRouter.get('/', ...admin, validate(c.listInput), c.list);
customerOrdersRouter.post('/', ...admin, validate(c.createInput), idempotency, c.create);
customerOrdersRouter.get('/:id/pdf', ...admin, validate(c.getInput), c.pdf);
customerOrdersRouter.post('/:id/attachments', ...admin, uploadOne('pdf', 'jpg', 'png'), validate(c.getInput), c.attach);
customerOrdersRouter.get('/:id', ...admin, validate(c.getInput), c.get);
customerOrdersRouter.patch('/:id', ...admin, validate(c.updateInput), c.update);
