import { Skeleton } from '@ui';
import { daysText } from '../format';
import { useMyBalances } from '../queries';

/** This year's balances for the signed-in person (app-flow.md §1.1 /me). Unpaid leave has no limit. */
export function BalanceCards() {
  const balances = useMyBalances();
  if (balances.isPending) return <Skeleton className="h-20 w-full" />;
  const rows = balances.data ?? [];
  if (rows.length === 0) return null;
  return (
    <section aria-label="Leave balance" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {rows
        .filter((b) => b.available !== null)
        .map((b) => (
          <div key={b.leaveType.id} className="rounded-md border border-border bg-card p-4">
            <p className="text-sm text-muted-foreground">{b.leaveType.name}</p>
            <p className="text-xl font-semibold tabular-nums">{daysText(b.available ?? 0)} left</p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {daysText(b.accrued + b.carriedIn)} this year · {String(b.used)} used
              {b.pending > 0 ? ` · ${String(b.pending)} waiting` : ''}
            </p>
          </div>
        ))}
    </section>
  );
}
