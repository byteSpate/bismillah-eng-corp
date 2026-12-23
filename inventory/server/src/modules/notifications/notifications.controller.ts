import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { notificationListQuerySchema } from '@shared/schemas/notifications';
import { sendList, sendNoContent, sendOk } from '../../lib/respond';
import { authOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as notifications from './notifications.service';

export const listInput = { query: notificationListQuerySchema };
export const readInput = { params: idParamsSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await notifications.list(authOf(res).userId, query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function unreadCount(_req: Request, res: Response): Promise<void> {
  sendOk(res, await notifications.unreadCount(authOf(res).userId));
}
export async function markRead(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, readInput);
  await notifications.markRead(authOf(res).userId, params.id);
  sendNoContent(res);
}
export async function markAllRead(_req: Request, res: Response): Promise<void> {
  await notifications.markAllRead(authOf(res).userId);
  sendNoContent(res);
}
