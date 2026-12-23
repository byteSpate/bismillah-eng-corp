import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notificationsApi } from './api';

/** app-flow.md §3: the bell polls every 60 s (no WebSockets, trd.md §2). A hidden tab doesn't poll. */
const POLL_MS = 60_000;

export const notificationKeys = {
  all: ['notifications'] as const,
  latest: ['notifications', 'latest'] as const,
  unreadCount: ['notifications', 'unread-count'] as const,
};

export function useUnreadCount() {
  return useQuery({ queryKey: notificationKeys.unreadCount, queryFn: notificationsApi.unreadCount, refetchInterval: POLL_MS });
}
/** Runs while the bell is open; every opening asks again. */
export function useLatestNotifications() {
  return useQuery({ queryKey: notificationKeys.latest, queryFn: notificationsApi.latest, staleTime: 0, refetchInterval: POLL_MS });
}

/**
 * A notification means a record changed elsewhere, so following one also refreshes the page's own
 * data: it may already be on screen or cached from before the change. The session (`auth`) stays.
 */
export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: notificationsApi.markRead,
    onSettled: () => queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'auth' }),
  });
}
export function useMarkAllRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: notificationsApi.markAllRead,
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}
