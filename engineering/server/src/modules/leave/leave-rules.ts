/**
 * Pure leave rules (trd.md §5.3): charged days and accrual. Days are counted in halves.
 */
import { DAYS_WORKED_PER_EARNED_DAY, type Session } from '@shared/schemas/leave';
import type { DayKind } from '@shared/schemas/attendance';
import type { LeaveTypeDoc } from './leave.model';

/** Rounds down to the half day. */
export const floorHalf = (days: number): number => Math.floor(days * 2) / 2;

/** Every date from start to end, inclusive ('YYYY-MM-DD'). */
export function datesFromTo(start: string, end: string): string[] {
  const out: string[] = [];
  const [y, m, d] = start.split('-').map(Number);
  const cursor = new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1));
  for (let date = start; date <= end;) {
    out.push(date);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    date = cursor.toISOString().slice(0, 10);
  }
  return out;
}

export interface LeaveSpan {
  startDate: string;
  endDate: string;
  startSession: Session;
  endSession: Session;
}

/**
 * The days a request takes, each with its weight (1 or 0.5). Weekends and holidays are skipped unless
 * the type counts them (app-flow.md §6.4); a start in the second half or an end in the first half is
 * half a day.
 */
export function chargedDates(
  span: LeaveSpan,
  countsHolidays: boolean,
  kindOf: (date: string) => DayKind,
): { date: string; weight: number }[] {
  const dates = datesFromTo(span.startDate, span.endDate);
  return dates
    .map((date) => {
      let weight = 1;
      if (span.startDate === span.endDate)
        weight = span.startSession === 'FIRST_HALF' && span.endSession === 'SECOND_HALF' ? 1 : 0.5;
      else if (date === span.startDate && span.startSession === 'SECOND_HALF') weight = 0.5;
      else if (date === span.endDate && span.endSession === 'FIRST_HALF') weight = 0.5;
      return { date, weight };
    })
    .filter(({ date }) => countsHolidays || kindOf(date) === 'WORKDAY');
}

export const sumWeights = (days: readonly { weight: number }[]): number =>
  days.reduce((s, d) => s + d.weight, 0);

/** Whole months from one business date to another (a part month does not count). */
export function monthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const months = ((ty ?? 0) - (fy ?? 0)) * 12 + ((tm ?? 0) - (fm ?? 0));
  return (td ?? 0) < (fd ?? 0) ? months - 1 : months;
}

/**
 * Days accrued in `year` (owner, 2026-12-19): UPFRONT the quota; PRO_RATED the quota × months
 * employed that year ÷ 12 (the join month counts); EARNED_BY_DAYS_WORKED 1 day per 18 days worked.
 * `maxAccrual` caps accrued + carried in.
 */
export function accruedDays(
  type: Pick<LeaveTypeDoc, 'accrualBasis' | 'annualQuota' | 'maxAccrual'>,
  joinDate: string,
  year: number,
  carriedIn: number,
  daysWorked: number,
): number {
  const joinYear = Number(joinDate.slice(0, 4));
  if (joinYear > year) return 0;
  let days: number;
  if (type.accrualBasis === 'EARNED_BY_DAYS_WORKED') {
    days = Math.floor(daysWorked / DAYS_WORKED_PER_EARNED_DAY);
  } else if (type.accrualBasis === 'PRO_RATED' && joinYear === year) {
    const months = 12 - Number(joinDate.slice(5, 7)) + 1;
    days = floorHalf((type.annualQuota * months) / 12);
  } else {
    days = type.annualQuota;
  }
  if (type.maxAccrual !== null) days = Math.max(0, Math.min(days, type.maxAccrual - carriedIn));
  return days;
}
