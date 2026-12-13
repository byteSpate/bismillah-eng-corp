import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { uploadOne } from '../../middlewares/upload';
import { validate } from '../../middlewares/validate';
import * as c from './customers.controller';

/** Read: everyone who sells. Write: customers.manage; Showroom staff quick-add through sales.create. */
export const customersRouter = Router();

customersRouter.get('/', authenticate, authorize('sales.read'), validate(c.listInput), c.list);
customersRouter.get('/export', authenticate, authorize('customers.manage'), validate(c.exportInput), c.exportFile);
customersRouter.post(
  '/import',
  authenticate,
  authorize('customers.manage'),
  uploadOne('xlsx'),
  validate(c.importInput),
  c.importFile,
);
customersRouter.post('/', authenticate, authorize('sales.create'), validate(c.createInput), c.create);
customersRouter.get('/:id/ledger', authenticate, authorize('sales.read'), validate(c.ledgerInput), c.ledgerView);
customersRouter.get('/:id/ledger.pdf', authenticate, authorize('customers.manage'), validate(c.ledgerInput), c.ledgerFile);
customersRouter.get('/:id', authenticate, authorize('sales.read'), validate(c.getInput), c.get);
customersRouter.patch('/:id', authenticate, authorize('customers.manage'), validate(c.updateInput), c.update);
