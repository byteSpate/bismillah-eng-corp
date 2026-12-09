import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './audit.controller';

export const auditRouter = Router();

auditRouter.get('/', authenticate, authorize('audit.read'), validate(c.listInput), c.list);
