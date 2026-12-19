import { formatBizDate } from '@shared/dates';
import type { LeaveRequestView, LeaveStatus } from '@shared/schemas/leave';
import { Badge, StatusBadge } from '@ui';

/** "1 day", "2.5 days" */
export const daysText = (n: number): string => `${String(n)} day${n === 1 ? '' : 's'}`;

/** "4 Mar 2027 (afternoon) to 7 Mar 2027" */
export function spanText(
  r: Pick<LeaveRequestView, 'startDate' | 'endDate' | 'startSession' | 'endSession'>,
): string {
  if (r.startDate === r.endDate) {
    const part =
      r.startSession === 'SECOND_HALF' ? ' (afternoon)' : r.endSession === 'FIRST_HALF' ? ' (morning)' : '';
    return `${formatBizDate(r.startDate)}${part}`;
  }
  const from = `${formatBizDate(r.startDate)}${r.startSession === 'SECOND_HALF' ? ' (afternoon)' : ''}`;
  const to = `${formatBizDate(r.endDate)}${r.endSession === 'FIRST_HALF' ? ' (morning)' : ''}`;
  return `${from} to ${to}`;
}

/** The shared status map has no Cancelled, and `ui/` is a copied folder: a neutral badge instead. */
export function LeaveStatusBadge({ status }: { status: LeaveStatus }) {
  return status === 'CANCELLED' ? <Badge tone="neutral">Cancelled</Badge> : <StatusBadge status={status} />;
}
