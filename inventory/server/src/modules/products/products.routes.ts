import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { uploadOne } from '../../middlewares/upload';
import { validate } from '../../middlewares/validate';
import * as c from './products.controller';

export const productsRouter = Router();

productsRouter.get('/', authenticate, authorize('products.read'), validate(c.listInput), c.list);
productsRouter.get('/lookup', authenticate, authorize('products.read'), validate(c.lookupInput), c.lookup);
productsRouter.get(
  '/export',
  authenticate,
  authorize('products.write'),
  validate(c.exportInput),
  c.exportFile,
);
productsRouter.post(
  '/import',
  authenticate,
  authorize('products.write'),
  uploadOne('xlsx'),
  validate(c.importInput),
  c.importFile,
);
productsRouter.post('/', authenticate, authorize('products.write'), validate(c.createInput), c.create);
productsRouter.get('/:id/movements', authenticate, authorize('products.write'), validate(c.movementsInput), c.movements);
productsRouter.get('/:id', authenticate, authorize('products.read'), validate(c.getInput), c.get);
productsRouter.patch('/:id', authenticate, authorize('products.write'), validate(c.updateInput), c.update);
