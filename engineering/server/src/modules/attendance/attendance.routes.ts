import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './attendance.controller';

/**
 * Attendance (trd.md §6.4 HR). Self: today, check-in, check-out and their own days (`attendance.self`;
 * rows are scoped to the actor in the service). Approve and the month report: Admin and a Manager
 * for their team (`attendance.team`). Enter and correct a day: Admin (`attendance.all`).
 */
export const attendanceRouter = Router();

attendanceRouter.get('/me/today', authenticate, authorize('attendance.self'), validate(c.noInput), c.today);
attendanceRouter.post('/check-in', authenticate, authorize('attendance.self'), validate(c.noInput), c.checkIn);
attendanceRouter.post('/check-out', authenticate, authorize('attendance.self'), validate(c.noInput), c.checkOut);
attendanceRouter.get('/report', authenticate, authorize('attendance.team'), validate(c.reportInput), c.monthReport);
attendanceRouter.get('/report/export', authenticate, authorize('attendance.team'), validate(c.exportInput), c.monthExport);
attendanceRouter.post('/approve-bulk', authenticate, authorize('attendance.team'), validate(c.bulkInput), c.approveBulk);
attendanceRouter.get('/', authenticate, authorize('attendance.self'), validate(c.listInput), c.list);
attendanceRouter.post('/', authenticate, authorize('attendance.all'), validate(c.createInput), c.create);
attendanceRouter.post('/:id/approve', authenticate, authorize('attendance.team'), validate(c.idInput), c.approve);
attendanceRouter.post('/:id/reject', authenticate, authorize('attendance.team'), validate(c.rejectInput), c.reject);
attendanceRouter.patch('/:id', authenticate, authorize('attendance.all'), validate(c.correctInput), c.correct);
