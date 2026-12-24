import { RiNotification3Line } from '@remixicon/react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { NotificationView } from '@shared/schemas/notifications';
import { Button, Popover, PopoverContent, PopoverTrigger, Skeleton, cn } from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { useLatestNotifications, useMarkAllRead, useMarkRead, useUnreadCount } from '../queries';

/** The top bar's bell (app-flow.md §3): unread count, the latest notifications, and their links. */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const unread = useUnreadCount().data?.count ?? 0;
  const markRead = useMarkRead();
  const markAllRead = useMarkAllRead();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
          >
            <RiNotification3Line size={18} aria-hidden />
            {unread > 0 ? (
              <span
                aria-hidden
                className="absolute top-0 right-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground"
              >
                {unread > 99 ? '99+' : unread}
              </span>
            ) : null}
          </Button>
        }
      />
      <PopoverContent label="Notifications" align="end" className="w-80 p-0">
        <div className="flex h-12 items-center justify-between gap-2 border-b border-border px-4">
          <h2 className="text-sm font-semibold">Notifications</h2>
          {unread > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={markAllRead.isPending}
              onClick={() => markAllRead.mutate(undefined, { onError: (err) => showError(err) })}
            >
              Mark all read
            </Button>
          ) : null}
        </div>
        <LatestNotifications
          onFollow={(n) => {
            setOpen(false);
            markRead.mutate(n.id, { onError: (err) => showError(err) });
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Mounted only while the bell is open, so the list loads on opening. */
function LatestNotifications({ onFollow }: { onFollow: (n: NotificationView) => void }) {
  const latest = useLatestNotifications();
  if (latest.isPending) {
    return (
      <div className="flex flex-col gap-2 p-4" aria-busy>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  if (!latest.data) {
    return (
      <div className="flex flex-col items-center gap-2 p-4 text-sm text-muted-foreground">
        Couldn&apos;t load notifications.
        <Button variant="outline" size="sm" onClick={() => void latest.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  const { rows, meta } = latest.data;
  if (rows.length === 0) return <p className="p-4 text-center text-sm text-muted-foreground">No notifications yet</p>;
  return (
    <div className="max-h-96 overflow-y-auto">
      <ul className="divide-y divide-border">
        {rows.map((n) => (
          <li key={n.id}>
            <NotificationRow notification={n} onFollow={() => onFollow(n)} />
          </li>
        ))}
      </ul>
      {meta.total > rows.length ? (
        <p className="border-t border-border p-2 text-center text-xs text-muted-foreground">Showing the latest {rows.length}</p>
      ) : null}
    </div>
  );
}

const rowClass =
  'flex w-full items-start gap-2 px-4 py-2 text-left text-sm transition-colors outline-none hover:bg-muted focus-visible:bg-muted motion-reduce:transition-none';

function NotificationRow({ notification: n, onFollow }: { notification: NotificationView; onFollow: () => void }) {
  const unread = n.readAt === null;
  const content = (
    <>
      <span aria-hidden className={cn('mt-2 size-2 shrink-0 rounded-full', unread && 'bg-info')} />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={cn('break-words', unread && 'font-semibold')}>
          {unread ? <span className="sr-only">Unread: </span> : null}
          {n.title}
        </span>
        {n.body ? <span className="text-xs break-words whitespace-pre-line text-muted-foreground">{n.body}</span> : null}
        <time dateTime={n.createdAt} className="text-xs text-muted-foreground">
          {formatDateTime(n.createdAt)}
        </time>
      </span>
    </>
  );
  return n.link ? (
    <Link to={n.link} onClick={onFollow} className={rowClass}>
      {content}
    </Link>
  ) : (
    <button type="button" onClick={onFollow} className={rowClass}>
      {content}
    </button>
  );
}
