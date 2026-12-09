import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './categories.controller';

export const categoriesRouter = Router();

categoriesRouter.get('/', authenticate, authorize('products.read'), validate(c.listInput), c.list);
categoriesRouter.post('/', authenticate, authorize('products.write'), validate(c.createInput), c.create);
categoriesRouter.patch('/:id', authenticate, authorize('products.write'), validate(c.updateInput), c.update);
categoriesRouter.delete('/:id', authenticate, authorize('products.write'), validate(c.removeInput), c.remove);
