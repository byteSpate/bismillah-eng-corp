import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { uploadOne } from '../../middlewares/upload';
import { validate } from '../../middlewares/validate';
import * as c from './settings.controller';

export const settingsRouter = Router();

settingsRouter.post('/company/logo', authenticate, authorize('settings.manage'), uploadOne('png', 'jpg'), validate(c.logoInput), c.uploadLogo);
settingsRouter.get('/:key', authenticate, authorize('settings.manage'), validate(c.getInput), c.get);
settingsRouter.put('/:key', authenticate, authorize('settings.manage'), validate(c.putInput), c.put);
