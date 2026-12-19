/**
 * Pure attendance rules (trd.md §5.3): the kind of a day, Late, worked minutes and the status a day
 * gets from its times. Times are read in Asia/Dhaka.
 */
import { TZDate } from '@date-fns/tz';
import { TIMEZONE } from '@shared/dates';
import type { AttendanceStatus, DayKind } from '@shared/schemas/attendance';
import type { AttendanceSetting } from '@shared/schemas/settings';

const minutesOf = (clock: string): number => {
  const [h, m] = clock.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** 0 = Sunday … 6 = Saturday, for a 'YYYY-MM-DD' business date. */
export function weekDayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1)).getUTCDay();
}

export function dayKindOf(date: string, rules: AttendanceSetting, holidays: ReadonlySet<string>): DayKind {
  if (holidays.has(date)) return 'HOLIDAY';
  return rules.weekendDays.includes(weekDayOf(date)) ? 'WEEKEND' : 'WORKDAY';
}

/** Minutes after midnight in Dhaka. */
export function dhakaMinutes(instant: Date): number {
  const t = new TZDate(instant.getTime(), TIMEZONE);
  return t.getHours() * 60 + t.getMinutes();
}

/** Minutes after office start, when past start + grace on a workday; else 0. */
export function lateMinutesOf(checkInAt: Date, kind: DayKind, rules: AttendanceSetting): number {
  if (kind !== 'WORKDAY') return 0;
  const after = dhakaMinutes(checkInAt) - minutesOf(rules.officeStart);
  return after > rules.graceMinutes ? after : 0;
}

export function workedMinutesOf(checkInAt: Date | null, checkOutAt: Date | null): number | null {
  if (!checkInAt || !checkOutAt) return null;
  return Math.max(0, Math.round((checkOutAt.getTime() - checkInAt.getTime()) / 60_000));
}

/** The status from the times alone: a check-in makes the day Present or Late, even on a weekend or holiday (app-flow.md §6.1). */
export function statusOf(checkInAt: Date | null, kind: DayKind, rules: AttendanceSetting): AttendanceStatus {
  if (checkInAt) return lateMinutesOf(checkInAt, kind, rules) > 0 ? 'LATE' : 'PRESENT';
  if (kind === 'HOLIDAY') return 'HOLIDAY';
  if (kind === 'WEEKEND') return 'WEEKEND';
  return 'ABSENT';
}

/** The dates of a month, 'YYYY-MM' → ['YYYY-MM-01', …]. */
export function datesOfMonth(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(y ?? 0, m ?? 1, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}
