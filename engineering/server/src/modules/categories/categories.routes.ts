import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './categories.controller';

export const categoriesRouter = Router();

categoriesRouter.get('/', authenticate, authorize('stock.manage'), validate(c.listInput), c.list);
categoriesRouter.post('/', authenticate, authorize('stock.manage'), validate(c.createInput), c.create);
categoriesRouter.patch('/:id', authenticate, authorize('stock.manage'), validate(c.updateInput), c.update);
categoriesRouter.delete('/:id', authenticate, authorize('stock.manage'), validate(c.removeInput), c.remove);
