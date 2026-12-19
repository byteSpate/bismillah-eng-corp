import { format } from 'date-fns';
import { TZDate } from '@date-fns/tz';
import { formatTime, TIMEZONE } from '@shared/dates';

/** "9:07 AM" from an API instant, or "—". */
export const timeText = (iso: string | null): string => (iso ? formatTime(new Date(iso)) : '—');

/** "8h 50m" */
export function durationText(minutes: number | null): string {
  if (minutes === null) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${String(h)}h ${String(m)}m` : `${String(m)}m`;
}

/** An instant as "HH:MM" in Dhaka, for a time input. */
export const clockOf = (iso: string | null): string =>
  iso ? format(new TZDate(new Date(iso).getTime(), TIMEZONE), 'HH:mm') : '';

/** A business date and an "HH:MM" Dhaka clock → an ISO instant. Dhaka is UTC+6 all year (no daylight saving). */
export const instantOf = (date: string, clock: string): string => `${date}T${clock}:00+06:00`;

/** "2026-12" → "Dec 2026" */
export function monthText(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return format(new Date(y ?? 0, (m ?? 1) - 1, 1), 'MMM yyyy');
}
