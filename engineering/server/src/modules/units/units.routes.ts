import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './units.controller';

export const unitsRouter = Router();

unitsRouter.get('/', authenticate, authorize('stock.manage'), validate(c.listInput), c.list);
unitsRouter.post('/', authenticate, authorize('stock.manage'), validate(c.createInput), c.create);
unitsRouter.patch('/:id', authenticate, authorize('stock.manage'), validate(c.updateInput), c.update);
unitsRouter.delete('/:id', authenticate, authorize('stock.manage'), validate(c.removeInput), c.remove);
