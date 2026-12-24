import type { NotificationListQuery, NotificationView, UnreadCount } from '@shared/schemas/notifications';
import { notFound } from '../../lib/errors';
import { pageWindow } from '../../lib/pagination';
import { Notification } from './notification.model';

/** Reading notifications (trd.md §6.4). Every query is limited to the signed-in user's own rows. */
export async function list(userId: string, q: NotificationListQuery): Promise<{ rows: NotificationView[]; total: number }> {
  const filter = { user: userId };
  const { skip, limit } = pageWindow(q);
  const [docs, total] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
  ]);
  const rows = docs.map((n) => ({
    id: String(n._id),
    kind: n.kind,
    title: n.title,
    body: n.body,
    link: n.link,
    readAt: n.readAt?.toISOString() ?? null,
    createdAt: n.createdAt.toISOString(),
  }));
  return { rows, total };
}

export async function unreadCount(userId: string): Promise<UnreadCount> {
  return { count: await Notification.countDocuments({ user: userId, readAt: null }) };
}

/** Reading it again changes nothing: the first time stays. */
export async function markRead(userId: string, id: string): Promise<void> {
  const own = { _id: id, user: userId };
  const { matchedCount } = await Notification.updateOne({ ...own, readAt: null }, { $set: { readAt: new Date() } });
  if (matchedCount === 0 && !(await Notification.exists(own))) throw notFound('Notification');
}

export async function markAllRead(userId: string): Promise<void> {
  await Notification.updateMany({ user: userId, readAt: null }, { $set: { readAt: new Date() } });
}
