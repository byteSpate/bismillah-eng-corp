import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { uploadOne } from '../../middlewares/upload';
import { validate } from '../../middlewares/validate';
import * as c from './products.controller';

export const productsRouter = Router();

productsRouter.get('/', authenticate, authorize('stock.manage'), validate(c.listInput), c.list);
productsRouter.get('/lookup', authenticate, authorize('stock.manage'), validate(c.lookupInput), c.lookup);
productsRouter.get(
  '/export',
  authenticate,
  authorize('stock.manage'),
  validate(c.exportInput),
  c.exportFile,
);
productsRouter.post(
  '/import',
  authenticate,
  authorize('stock.manage'),
  uploadOne('xlsx'),
  validate(c.importInput),
  c.importFile,
);
productsRouter.post('/', authenticate, authorize('stock.manage'), validate(c.createInput), c.create);
productsRouter.get('/:id/movements', authenticate, authorize('stock.manage'), validate(c.movementsInput), c.movements);
productsRouter.get('/:id', authenticate, authorize('stock.manage'), validate(c.getInput), c.get);
productsRouter.patch('/:id', authenticate, authorize('stock.manage'), validate(c.updateInput), c.update);
