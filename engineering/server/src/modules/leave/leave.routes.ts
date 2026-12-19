import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './leave.controller';

/**
 * Leave (trd.md §6.4 HR). Types: everyone reads, Admin edits (`settings.manage`). Own balances,
 * apply, own requests and cancel: `leave.self` (scoped to the actor in the service). Approve, reject,
 * team balances and the calendar: Admin and a Manager for their team (`leave.team`).
 */
export const leaveTypesRouter = Router();
leaveTypesRouter.get('/', authenticate, authorize('leave.self'), validate(c.noInput), c.listTypes);
leaveTypesRouter.put(
  '/:id',
  authenticate,
  authorize('settings.manage'),
  validate(c.updateTypeInput),
  c.updateType,
);

export const leaveBalancesRouter = Router();
leaveBalancesRouter.get('/me', authenticate, authorize('leave.self'), validate(c.balanceInput), c.myBalances);
leaveBalancesRouter.get('/', authenticate, authorize('leave.team'), validate(c.balanceInput), c.balances);

export const leaveRequestsRouter = Router();
leaveRequestsRouter.get(
  '/preview',
  authenticate,
  authorize('leave.self'),
  validate(c.previewInput),
  c.preview,
);
leaveRequestsRouter.get('/', authenticate, authorize('leave.self'), validate(c.listInput), c.list);
leaveRequestsRouter.post('/', authenticate, authorize('leave.self'), validate(c.applyInput), c.apply);
leaveRequestsRouter.post(
  '/:id/approve',
  authenticate,
  authorize('leave.team'),
  validate(c.idInput),
  c.approve,
);
leaveRequestsRouter.post(
  '/:id/reject',
  authenticate,
  authorize('leave.team'),
  validate(c.rejectInput),
  c.reject,
);
leaveRequestsRouter.post('/:id/cancel', authenticate, authorize('leave.self'), validate(c.idInput), c.cancel);

export const leaveCalendarRouter = Router();
leaveCalendarRouter.get('/', authenticate, authorize('leave.team'), validate(c.calendarInput), c.calendar);
