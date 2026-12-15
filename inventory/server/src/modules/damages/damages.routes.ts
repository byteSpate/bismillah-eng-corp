import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { idempotency } from '../../middlewares/idempotency';
import { validate } from '../../middlewares/validate';
import * as c from './damages.controller';

/**
 * Damage (FR-A6-01/03): report A M S (`damage.report`); list, view and print A M (`damage.manage`);
 * write off and restore Admin (`stock.adjust`, owner's choice 2026-12-13).
 */
export const damagesRouter = Router();

damagesRouter.get('/', authenticate, authorize('damage.manage'), validate(c.listInput), c.list);
damagesRouter.get('/report.pdf', authenticate, authorize('damage.manage'), validate(c.reportInput), c.reportPdf);
damagesRouter.get('/:id', authenticate, authorize('damage.manage'), validate(c.getInput), c.get);
damagesRouter.post('/', authenticate, authorize('damage.report'), validate(c.createInput), idempotency, c.create);
damagesRouter.post('/:id/write-off', authenticate, authorize('stock.adjust'), validate(c.writeOffInput), c.writeOff);
damagesRouter.post('/:id/restore', authenticate, authorize('stock.adjust'), validate(c.restoreInput), c.restore);
