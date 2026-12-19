import { todayBizDate } from '@shared/dates';
import { logger } from '../lib/logger';
import { yearRollover } from '../modules/leave/leave.service';

/**
 * `node dist/cli.js leave:year-rollover [YYYY]`, on 1 January at 00:10 Asia/Dhaka (architecture.md §6):
 * carries unused leave into the new year for types that carry forward (Earned by default), up to
 * their cap. Without a year it uses this year. Safe to run again.
 */
export async function leaveYearRollover(yearArg?: string): Promise<void> {
  const year = Number(yearArg ?? todayBizDate().slice(0, 4));
  if (!Number.isInteger(year) || year < 2000 || year > 2100)
    throw new Error(`Bad year "${String(yearArg)}"; use YYYY.`);
  const result = await yearRollover(year);
  logger().info({ job: 'leave:year-rollover', year, ...result }, 'leave year rolled over');
}
