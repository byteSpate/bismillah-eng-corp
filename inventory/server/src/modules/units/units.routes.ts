import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './units.controller';

export const unitsRouter = Router();

unitsRouter.get('/', authenticate, authorize('products.read'), validate(c.listInput), c.list);
unitsRouter.post('/', authenticate, authorize('products.write'), validate(c.createInput), c.create);
unitsRouter.patch('/:id', authenticate, authorize('products.write'), validate(c.updateInput), c.update);
unitsRouter.delete('/:id', authenticate, authorize('products.write'), validate(c.removeInput), c.remove);
