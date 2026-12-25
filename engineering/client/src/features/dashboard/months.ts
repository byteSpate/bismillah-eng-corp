import type { ReportRange } from '@shared/schemas/reports';
import { shift } from '../reports/range';

/** The last `count` calendar months up to `today`, oldest first; the current one ends today. */
export function lastMonths(today: string, count: number): ReportRange[] {
  const months: ReportRange[] = [{ from: `${today.slice(0, 7)}-01`, to: today }];
  while (months.length < count) {
    const to = shift(months[0]?.from ?? today, -1);
    months.unshift({ from: `${to.slice(0, 7)}-01`, to });
  }
  return months;
}
