import { RiTimeLine } from '@remixicon/react';
import { useState } from 'react';
import { formatBizDate, todayBizDate } from '@shared/dates';
import type { AttendanceView } from '@shared/schemas/attendance';
import { Badge, DataTable, EmptyState, Input, StatusBadge, type Column } from '@ui';
import { durationText, monthText, timeText } from '../format';
import { useAttendanceList } from '../queries';

const lastDayOf = (month: string): string => {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y ?? 0, m ?? 1, 0)).getUTCDate()).padStart(2, '0')}`;
};

const COLUMNS: Column<AttendanceView>[] = [
  {
    key: 'date',
    header: 'Date',
    className: 'whitespace-nowrap tabular-nums',
    cell: (d) => formatBizDate(d.date),
  },
  { key: 'in', header: 'In', className: 'tabular-nums', cell: (d) => timeText(d.checkInAt) },
  { key: 'out', header: 'Out', className: 'tabular-nums', cell: (d) => timeText(d.checkOutAt) },
  { key: 'worked', header: 'Worked', className: 'tabular-nums', cell: (d) => durationText(d.workedMinutes) },
  {
    key: 'status',
    header: 'Status',
    cell: (d) => (
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        {d.status ? <StatusBadge status={d.status} /> : null}
        {d.approval !== 'NOT_REQUIRED' ? <StatusBadge status={d.approval} /> : null}
        {d.missingCheckOut ? <Badge tone="warning">Missing check-out</Badge> : null}
      </div>
    ),
  },
  {
    key: 'note',
    header: 'Note',
    cell: (d) => <span className="text-muted-foreground">{d.approvalNote ?? ''}</span>,
  },
];

/** One month of the signed-in person's days (their own only; the server scopes it). */
export function MyDaysTable() {
  const [month, setMonth] = useState(todayBizDate().slice(0, 7));
  const [page, setPage] = useState(1);
  const list = useAttendanceList({ from: `${month}-01`, to: lastDayOf(month), page, limit: 31 });
  return (
    <DataTable
      columns={COLUMNS}
      rows={list.data?.rows ?? []}
      rowKey={(d) => d.id ?? d.date}
      loading={list.isPending}
      toolbar={
        <Input
          type="month"
          aria-label="Month"
          className="w-44"
          value={month}
          onChange={(e) => {
            if (e.target.value) {
              setMonth(e.target.value);
              setPage(1);
            }
          }}
        />
      }
      pagination={list.data ? { ...list.data.meta, onPageChange: setPage } : undefined}
      empty={
        <EmptyState
          icon={<RiTimeLine size={32} />}
          title={`No days in ${monthText(month)}`}
          message="Days show here once you check in or the day is closed."
        />
      }
    />
  );
}
