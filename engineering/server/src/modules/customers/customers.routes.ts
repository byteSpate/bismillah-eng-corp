import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { uploadOne } from '../../middlewares/upload';
import { validate } from '../../middlewares/validate';
import * as c from './customers.controller';

/** Engineering customers: Admin only (`parties.manage`). */
export const customersRouter = Router();

customersRouter.get('/', authenticate, authorize('parties.manage'), validate(c.listInput), c.list);
customersRouter.get('/export', authenticate, authorize('parties.manage'), validate(c.exportInput), c.exportFile);
customersRouter.post(
  '/import',
  authenticate,
  authorize('parties.manage'),
  uploadOne('xlsx'),
  validate(c.importInput),
  c.importFile,
);
customersRouter.post('/', authenticate, authorize('parties.manage'), validate(c.createInput), c.create);
customersRouter.get('/:id/ledger', authenticate, authorize('parties.manage'), validate(c.ledgerInput), c.ledgerView);
customersRouter.get('/:id/ledger.pdf', authenticate, authorize('parties.manage'), validate(c.ledgerInput), c.ledgerFile);
customersRouter.get('/:id', authenticate, authorize('parties.manage'), validate(c.getInput), c.get);
customersRouter.patch('/:id', authenticate, authorize('parties.manage'), validate(c.updateInput), c.update);
