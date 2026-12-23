import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate';
import { authorize } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import * as c from './notifications.controller';

/** The top bar's bell (app-flow.md §3): any signed-in role, own notifications only. */
export const notificationsRouter = Router();

notificationsRouter.get('/', authenticate, authorize('self'), validate(c.listInput), c.list);
notificationsRouter.get('/unread-count', authenticate, authorize('self'), c.unreadCount);
notificationsRouter.post('/read-all', authenticate, authorize('self'), c.markAllRead);
notificationsRouter.post('/:id/read', authenticate, authorize('self'), validate(c.readInput), c.markRead);
