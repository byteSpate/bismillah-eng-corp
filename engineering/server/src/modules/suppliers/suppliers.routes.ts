import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { uploadOne } from '../../middlewares/upload';
import { validate } from '../../middlewares/validate';
import * as c from './suppliers.controller';

/** Engineering suppliers and subcontractors: Admin only (`parties.manage`). */
export const suppliersRouter = Router();

suppliersRouter.get('/', authenticate, authorize('parties.manage'), validate(c.listInput), c.list);
suppliersRouter.get('/export', authenticate, authorize('parties.manage'), validate(c.exportInput), c.exportFile);
suppliersRouter.post(
  '/import',
  authenticate,
  authorize('parties.manage'),
  uploadOne('xlsx'),
  validate(c.importInput),
  c.importFile,
);
suppliersRouter.post('/', authenticate, authorize('parties.manage'), validate(c.createInput), c.create);
suppliersRouter.get('/:id/ledger', authenticate, authorize('parties.manage'), validate(c.ledgerInput), c.ledgerView);
suppliersRouter.get('/:id', authenticate, authorize('parties.manage'), validate(c.getInput), c.get);
suppliersRouter.patch('/:id', authenticate, authorize('parties.manage'), validate(c.updateInput), c.update);
