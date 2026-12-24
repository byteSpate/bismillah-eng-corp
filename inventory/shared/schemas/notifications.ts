/** In-app notifications (schema.md §1, trd.md §6.4). Everyone sees only their own. */
import { z } from 'zod';
import { listQuerySchema } from './common';

export const notificationListQuerySchema = listQuerySchema.pick({ page: true, limit: true });
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

export const notificationViewSchema = z.object({
  id: z.string(),
  kind: z.string(),
  title: z.string(),
  body: z.string().nullable(),
  /** The page it is about, as a path in this app. */
  link: z.string().nullable(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type NotificationView = z.infer<typeof notificationViewSchema>;

export const unreadCountSchema = z.object({ count: z.number().int() });
export type UnreadCount = z.infer<typeof unreadCountSchema>;
