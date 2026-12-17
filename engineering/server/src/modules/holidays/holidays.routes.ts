import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './holidays.controller';

/** Holidays (trd.md §6.4 HR): every role reads (`attendance.self`); Admin (`attendance.all`) writes. */
export const holidaysRouter = Router();

holidaysRouter.get('/', authenticate, authorize('attendance.self'), validate(c.listInput), c.list);
holidaysRouter.post('/', authenticate, authorize('attendance.all'), validate(c.createInput), c.create);
holidaysRouter.patch('/:id', authenticate, authorize('attendance.all'), validate(c.updateInput), c.update);
holidaysRouter.delete('/:id', authenticate, authorize('attendance.all'), validate(c.removeInput), c.remove);
