import { RiLoginBoxLine, RiLogoutBoxLine } from '@remixicon/react';
import { formatBizDate } from '@shared/dates';
import { Button, Skeleton, StatusBadge, toast } from '@ui';
import { showError } from '../../../lib/errors';
import { durationText, timeText } from '../format';
import { usePunch, useToday } from '../queries';

/** /me today card (app-flow.md §6.1): one big, thumb-friendly button; server time is used. */
export function TodayCard() {
  const today = useToday();
  const punch = usePunch();
  if (today.isPending) return <Skeleton className="h-40 w-full max-w-xl" />;
  if (!today.data) return null;
  const t = today.data;
  const day = t.day;

  const press = (kind: 'in' | 'out') =>
    punch.mutate(kind, {
      onSuccess: () => toast.success(kind === 'in' ? 'Checked in' : 'Checked out'),
      onError: (err) => showError(err),
    });

  return (
    <section
      aria-labelledby="today-title"
      className="flex max-w-xl flex-col gap-4 rounded-lg border border-border bg-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="today-title" className="text-lg font-semibold">
          Today · {formatBizDate(t.date)}
        </h2>
        {t.dayKind !== 'WORKDAY' ? <StatusBadge status={t.dayKind} /> : null}
      </div>
      {t.holidayName ? <p className="text-sm text-muted-foreground">{t.holidayName}</p> : null}

      {!t.linked ? (
        <p
          role="status"
          className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-warning"
        >
          Your login isn’t linked to an employee yet; ask Admin.
        </p>
      ) : !t.selfCheckInAllowed ? (
        <p className="text-sm text-muted-foreground">
          Your attendance is recorded by the office machine or Admin.
        </p>
      ) : null}

      {day?.checkInAt ? (
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Checked in</dt>
            <dd className="font-semibold tabular-nums">{timeText(day.checkInAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Checked out</dt>
            <dd className="font-semibold tabular-nums">{timeText(day.checkOutAt)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Worked</dt>
            <dd className="font-semibold tabular-nums">{durationText(day.workedMinutes)}</dd>
          </div>
          <div className="flex flex-col items-start gap-1">
            <dt className="text-muted-foreground">Status</dt>
            <dd className="flex flex-wrap gap-1">
              {day.status ? <StatusBadge status={day.status} /> : null}
              {day.approval !== 'NOT_REQUIRED' ? <StatusBadge status={day.approval} /> : null}
            </dd>
          </div>
          {day.lateMinutes > 0 ? (
            <p className="col-span-full text-sm text-warning">Late {durationText(day.lateMinutes)}</p>
          ) : null}
          {day.approvalNote ? (
            <p className="col-span-full text-sm text-muted-foreground">Note: {day.approvalNote}</p>
          ) : null}
        </dl>
      ) : t.linked && t.selfCheckInAllowed ? (
        <p className="text-sm text-muted-foreground">Not checked in yet.</p>
      ) : null}

      {t.canCheckIn ? (
        <Button size="lg" className="w-full sm:w-auto" disabled={punch.isPending} onClick={() => press('in')}>
          <RiLoginBoxLine size={20} />
          {punch.isPending ? 'Checking in…' : 'Check in'}
        </Button>
      ) : null}
      {t.canCheckOut ? (
        <Button
          size="lg"
          variant="outline"
          className="w-full sm:w-auto"
          disabled={punch.isPending}
          onClick={() => press('out')}
        >
          <RiLogoutBoxLine size={20} />
          {punch.isPending ? 'Checking out…' : 'Check out'}
        </Button>
      ) : null}
    </section>
  );
}
