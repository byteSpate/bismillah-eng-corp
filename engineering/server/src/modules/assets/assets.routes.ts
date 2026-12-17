import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { uploadOne } from '../../middlewares/upload';
import { validate } from '../../middlewares/validate';
import * as c from './assets.controller';

/** Assets (trd.md §6.4): Admin only (`assets.manage`); every other role gets 403 (SC-4). */
export const assetsRouter = Router();

assetsRouter.get('/', authenticate, authorize('assets.manage'), validate(c.listInput), c.list);
assetsRouter.get('/export', authenticate, authorize('assets.manage'), validate(c.exportInput), c.exportFile);
assetsRouter.post('/import', authenticate, authorize('assets.manage'), uploadOne('xlsx'), validate(c.importInput), c.importFile);
assetsRouter.post('/', authenticate, authorize('assets.manage'), validate(c.createInput), c.create);
assetsRouter.get('/:id', authenticate, authorize('assets.manage'), validate(c.getInput), c.get);
assetsRouter.patch('/:id', authenticate, authorize('assets.manage'), validate(c.updateInput), c.update);
assetsRouter.post('/:id/assign', authenticate, authorize('assets.manage'), validate(c.assignInput), c.assign);
assetsRouter.post('/:id/return', authenticate, authorize('assets.manage'), validate(c.returnInput), c.giveBack);
