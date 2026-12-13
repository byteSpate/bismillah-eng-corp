import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { uploadOne } from '../../middlewares/upload';
import { validate } from '../../middlewares/validate';
import * as c from './opening.controller';

/** Opening balance: Admin only (`opening.manage`, FR-A2-01…03). */
export const openingRouter = Router();
const admin = [authenticate, authorize('opening.manage')] as const;

openingRouter.get('/', ...admin, validate(c.getInput), c.get);
openingRouter.put('/', ...admin, validate(c.updateInput), c.update);
openingRouter.get('/stock-lines', ...admin, validate(c.linesInput), c.lines);
openingRouter.put('/stock-lines', ...admin, validate(c.putLinesInput), c.putLines);
openingRouter.get('/stock-lines/export', ...admin, validate(c.exportInput), c.exportFile);
openingRouter.post('/stock-lines/import', ...admin, uploadOne('xlsx'), validate(c.importInput), c.importFile);
openingRouter.post('/lock', ...admin, validate(c.lockInput), c.lock);
openingRouter.post('/changes', ...admin, validate(c.changeInput), c.change);
