import { notificationViewSchema, unreadCountSchema, type NotificationView, type UnreadCount } from '@shared/schemas/notifications';
import { api, type ListMeta } from '../../lib/http';

export const notificationsApi = {
  /** The first page (the latest 25). The bell shows no older ones. */
  latest: (): Promise<{ rows: NotificationView[]; meta: ListMeta }> => api.list('/notifications', notificationViewSchema),
  unreadCount: (): Promise<UnreadCount> => api.get('/notifications/unread-count', unreadCountSchema),
  markRead: (id: string): Promise<void> => api.sendNoContent('POST', `/notifications/${id}/read`),
  markAllRead: (): Promise<void> => api.sendNoContent('POST', '/notifications/read-all'),
};
