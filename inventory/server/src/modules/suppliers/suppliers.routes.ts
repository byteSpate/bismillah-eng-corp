import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { uploadOne } from '../../middlewares/upload';
import { validate } from '../../middlewares/validate';
import * as c from './suppliers.controller';

/** Read: purchases.read (Showroom staff see the list). Write: purchases.write (Admin, Manager). */
export const suppliersRouter = Router();

suppliersRouter.get('/', authenticate, authorize('purchases.read'), validate(c.listInput), c.list);
suppliersRouter.get('/export', authenticate, authorize('purchases.write'), validate(c.exportInput), c.exportFile);
suppliersRouter.post(
  '/import',
  authenticate,
  authorize('purchases.write'),
  uploadOne('xlsx'),
  validate(c.importInput),
  c.importFile,
);
suppliersRouter.post('/', authenticate, authorize('purchases.write'), validate(c.createInput), c.create);
suppliersRouter.get('/:id/ledger', authenticate, authorize('purchases.write'), validate(c.ledgerInput), c.ledgerView);
suppliersRouter.get('/:id', authenticate, authorize('purchases.read'), validate(c.getInput), c.get);
suppliersRouter.patch('/:id', authenticate, authorize('purchases.write'), validate(c.updateInput), c.update);
