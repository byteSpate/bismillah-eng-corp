import { toPaisa } from '@shared/units';
import type { SalesReport } from '@shared/schemas/reports';
import { shift } from '../reports/range';

/** Sales per day for the 14 days up to `today`, and the last 7 days against the 7 before. */
export function twoWeeks(rows: SalesReport['rows'], today: string) {
  const days = Array.from({ length: 14 }, (_, i) => ({
    date: shift(today, i - 13),
    paisa: 0,
    latest: i > 6,
  }));
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const r of rows) {
    const day = byDate.get(r.date.slice(0, 10));
    if (day) day.paisa += toPaisa(r.total);
  }
  const sum = (latest: boolean) => days.reduce((n, d) => (d.latest === latest ? n + d.paisa : n), 0);
  const [week, before] = [sum(true), sum(false)];
  /** Whole percent up or down; null when there is nothing to compare with. */
  return { days, week, change: before > 0 ? Math.round(((week - before) / before) * 100) : null };
}
