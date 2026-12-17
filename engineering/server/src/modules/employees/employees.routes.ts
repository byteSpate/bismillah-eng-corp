import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './employees.controller';

/** Employees (trd.md §6.4 HR): Admin (`attendance.all`) for now; M5 adds a Manager's read of their team. */
export const employeesRouter = Router();

employeesRouter.get('/', authenticate, authorize('attendance.all'), validate(c.listInput), c.list);
employeesRouter.post('/', authenticate, authorize('attendance.all'), validate(c.createInput), c.create);
employeesRouter.get('/:id', authenticate, authorize('attendance.all'), validate(c.getInput), c.get);
employeesRouter.patch('/:id', authenticate, authorize('attendance.all'), validate(c.updateInput), c.update);
