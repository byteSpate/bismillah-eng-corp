import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { uploadOne } from '../../middlewares/upload';
import { validate } from '../../middlewares/validate';
import * as c from './bills.controller';

/** Supplier bills (trd.md §6.4): Admin only (`eng.manage`); void needs `records.void`. */
export const billsRouter = Router();
const admin = [authenticate, authorize('eng.manage')];

billsRouter.get('/', ...admin, validate(c.listInput), c.list);
billsRouter.post('/', ...admin, validate(c.createInput), idempotency, c.create);
billsRouter.get('/:id/pdf', ...admin, validate(c.getInput), c.pdf);
billsRouter.post('/:id/attachments', ...admin, uploadOne('pdf', 'jpg', 'png'), validate(c.getInput), c.attach);
billsRouter.get('/:id', ...admin, validate(c.getInput), c.get);
billsRouter.post('/:id/void', authenticate, authorize('records.void'), validate(c.voidInput), c.voidOne);
