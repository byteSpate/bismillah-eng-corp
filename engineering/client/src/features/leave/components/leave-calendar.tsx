import { RiCalendarLine } from '@remixicon/react';
import { useState } from 'react';
import { todayBizDate } from '@shared/dates';
import type { LeaveRequestView } from '@shared/schemas/leave';
import {
  cn,
  EmptyState,
  Input,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@ui';
import { monthText } from '../../attendance/format';
import { spanText } from '../format';
import { useLeaveCalendar } from '../queries';

const daysIn = (month: string): string[] => {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y ?? 0, m ?? 1, 0)).getUTCDate();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
};

/**
 * The leave calendar (FR-B5-04): one row per person with leave in the month, one column per day.
 * Approved leave is filled; pending is outlined. Admin sees everyone, a Manager the team.
 */
export function LeaveCalendar() {
  const [month, setMonth] = useState(todayBizDate().slice(0, 7));
  const calendar = useLeaveCalendar(month);
  const days = daysIn(month);
  const rows = calendar.data ?? [];
  const people = [...new Map(rows.map((r) => [r.employee.id, r.employee])).values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const on = (employeeId: string, date: string): LeaveRequestView | undefined =>
    rows.find((r) => r.employee.id === employeeId && r.startDate <= date && r.endDate >= date);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <Input
          type="month"
          aria-label="Month"
          className="w-44"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
        <div className="flex items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="size-3 rounded-sm bg-info" /> Approved
          </span>
          <span className="flex items-center gap-1">
            <span className="size-3 rounded-sm border border-warning" /> Pending
          </span>
        </div>
      </div>
      {calendar.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : people.length === 0 ? (
        <EmptyState
          icon={<RiCalendarLine size={32} />}
          title={`No leave in ${monthText(month)}`}
          message="Approved and pending leave shows here."
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <Table aria-label={`Leave in ${monthText(month)}`}>
            <TableHeader>
              <TableRow>
                <TableHead className="sticky left-0 bg-card">Employee</TableHead>
                {days.map((d) => (
                  <TableHead
                    key={d}
                    className={cn(
                      'w-7 px-0 text-center tabular-nums',
                      d === todayBizDate() && 'text-foreground',
                    )}
                  >
                    {String(Number(d.slice(8)))}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {people.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="sticky left-0 whitespace-nowrap bg-card font-semibold">
                    {p.name}
                  </TableCell>
                  {days.map((d) => {
                    const r = on(p.id, d);
                    return (
                      <TableCell key={d} className="px-0.5 py-1">
                        {r ? (
                          <span
                            title={`${r.leaveType.name}: ${spanText(r)}`}
                            aria-label={`${p.name}, ${r.leaveType.name}, ${r.status === 'APPROVED' ? 'approved' : 'pending'}`}
                            className={cn(
                              'block h-5 rounded-sm',
                              r.status === 'APPROVED' ? 'bg-info' : 'border border-warning',
                            )}
                          />
                        ) : null}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
