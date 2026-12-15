/**
 * Business dates are 'YYYY-MM-DD' strings in Asia/Dhaka (trd.md §5.4). Instants stay UTC Dates.
 * Copied file: Inventory holds the original.
 */
import { format } from 'date-fns';
import { TZDate } from '@date-fns/tz';
import { z } from 'zod';

export const TIMEZONE = 'Asia/Dhaka';
const BIZ_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function toBizDate(instant: Date): string {
  return format(new TZDate(instant.getTime(), TIMEZONE), 'yyyy-MM-dd');
}
export function todayBizDate(now: Date = new Date()): string {
  return toBizDate(now);
}
export function isBizDate(value: string): boolean {
  if (!BIZ_DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1));
  return date.getUTCFullYear() === y && date.getUTCMonth() === (m ?? 1) - 1 && date.getUTCDate() === d;
}
export const bizDateSchema = z.string().refine(isBizDate, 'Enter a date as YYYY-MM-DD');

/** "03 Dec 2026" */
export function formatBizDate(bizDate: string): string {
  const [y, m, d] = bizDate.split('-').map(Number);
  return format(new Date(y ?? 0, (m ?? 1) - 1, d ?? 1), 'dd MMM yyyy');
}
/** "9:07 AM" in Asia/Dhaka */
export function formatTime(instant: Date): string {
  return format(new TZDate(instant.getTime(), TIMEZONE), 'h:mm a');
}
