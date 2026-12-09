import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './users.controller';

export const usersRouter = Router();

usersRouter.get('/', authenticate, authorize('users.manage'), validate(c.listInput), c.list);
usersRouter.post('/', authenticate, authorize('users.manage'), validate(c.createInput), c.create);
usersRouter.get('/:id', authenticate, authorize('users.manage'), validate(c.getInput), c.get);
usersRouter.patch('/:id', authenticate, authorize('users.manage'), validate(c.updateInput), c.update);
usersRouter.post('/:id/reset-password', authenticate, authorize('users.manage'), validate(c.resetInput), c.resetPassword);
