import { formatBizDate, formatTime, toBizDate } from '@shared/dates';

/** ISO instant from the API → "03 Dec 2026, 9:07 AM" in Dhaka time. */
export function formatDateTime(iso: string): string {
  const instant = new Date(iso);
  return `${formatBizDate(toBizDate(instant))}, ${formatTime(instant)}`;
}
