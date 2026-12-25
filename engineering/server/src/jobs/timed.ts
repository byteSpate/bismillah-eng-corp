/**
 * The jobs a host's timer may start over HTTP, for a host without cron, as Vercel (ADR-0008).
 * Its timer is only exact to the hour: both Engineering jobs run between 00:00 and 01:00 Asia/Dhaka, so
 * the attendance day to close is the one that just ended.
 */
import { todayBizDate } from '@shared/dates';
import { attendanceCloseDay } from './attendance-close-day';
import { leaveYearRollover } from './leave-year-rollover';
import { seed } from './seed';
import { stockIntegrity } from './stock-integrity';

const DAY_MS = 24 * 60 * 60 * 1000;

export const TIMED_JOBS: Readonly<Record<string, () => Promise<unknown>>> = {
  seed,
  'stock-integrity': stockIntegrity,
  'attendance-close-day': () => attendanceCloseDay(todayBizDate(new Date(Date.now() - DAY_MS))),
  'leave-year-rollover': () => leaveYearRollover(),
};
