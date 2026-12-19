import { todayBizDate, isBizDate } from '@shared/dates';
import { logger } from '../lib/logger';
import { closeDay } from '../modules/attendance/attendance.service';

/**
 * `node dist/cli.js attendance:close-day [YYYY-MM-DD]`, daily at 23:55 Asia/Dhaka (architecture.md §6):
 * Absent for workdays with no record, Weekend/Holiday otherwise, and missing check-outs flagged.
 * Without a date it closes today. Safe to run again.
 */
export async function attendanceCloseDay(dateArg?: string): Promise<void> {
  const date = dateArg ?? todayBizDate();
  if (!isBizDate(date)) throw new Error(`Bad date "${date}"; use YYYY-MM-DD.`);
  const result = await closeDay(date);
  logger().info({ job: 'attendance:close-day', date, ...result }, 'attendance day closed');
}
