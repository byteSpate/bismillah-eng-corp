import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './files.controller';

/** trd.md §6.4 Files: any signed-in user reaches the route; the owning record decides (files.service). */
export const filesRouter = Router();

filesRouter.get('/:id', authenticate, authorize('self'), validate(c.getInput), c.get);
