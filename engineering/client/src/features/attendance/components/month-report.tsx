import { RiDownloadLine, RiTimeLine } from '@remixicon/react';
import { useState } from 'react';
import { todayBizDate } from '@shared/dates';
import { STATUS_CODES, type AttendanceStatus } from '@shared/schemas/attendance';
import {
  Button,
  EmptyState,
  Input,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from '@ui';
import { showError } from '../../../lib/errors';
import { attendanceApi } from '../api';
import { monthText } from '../format';
import { useAttendanceReport } from '../queries';

const CELL_TONE: Record<AttendanceStatus, string> = {
  PRESENT: 'text-success',
  LATE: 'text-warning',
  ABSENT: 'text-danger',
  ON_LEAVE: 'text-info',
  HOLIDAY: 'text-muted-foreground',
  WEEKEND: 'text-muted-foreground',
};

/** Month report (FR-B4-05): employees × days, with Excel (full grid) and PDF (totals) downloads. */
export function MonthReport() {
  const [month, setMonth] = useState(todayBizDate().slice(0, 7));
  const report = useAttendanceReport(month);
  const [busy, setBusy] = useState<'xlsx' | 'pdf' | null>(null);
  const download = (format: 'xlsx' | 'pdf') => {
    setBusy(format);
    attendanceApi
      .exportReport(month, format)
      .catch((err: unknown) => showError(err))
      .finally(() => setBusy(null));
  };
  const r = report.data;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="month"
          aria-label="Month"
          className="w-44"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
        <div className="ml-auto flex gap-2">
          <Button variant="outline" disabled={busy !== null} onClick={() => download('xlsx')}>
            <RiDownloadLine size={18} />
            Excel
          </Button>
          <Button variant="outline" disabled={busy !== null} onClick={() => download('pdf')}>
            <RiDownloadLine size={18} />
            PDF
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        P Present · L Late · A Absent · LV On leave · H Holiday · W Weekend · blank: no record
      </p>
      {report.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : !r || r.rows.length === 0 ? (
        <EmptyState
          icon={<RiTimeLine size={32} />}
          title={`No one to report for ${monthText(month)}`}
          message="Employees show here once they’re on the books."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="sticky left-0 bg-card">Employee</TableHead>
                {r.days.map((d) => (
                  <TableHead
                    key={d.date}
                    className={cn(
                      'px-1 text-center tabular-nums',
                      d.dayKind !== 'WORKDAY' && 'text-muted-foreground',
                    )}
                  >
                    {d.date.slice(8)}
                  </TableHead>
                ))}
                <TableHead className="text-right">Present</TableHead>
                <TableHead className="text-right">Late</TableHead>
                <TableHead className="text-right">Absent</TableHead>
                <TableHead className="text-right">Leave</TableHead>
                <TableHead className="text-right">Missing out</TableHead>
                <TableHead className="text-right">Pending</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.rows.map((row) => (
                <TableRow key={row.employee.id}>
                  <TableCell className="sticky left-0 bg-card whitespace-nowrap font-semibold">
                    {row.employee.name}
                  </TableCell>
                  {row.cells.map((c, i) => (
                    <TableCell
                      key={r.days[i]?.date ?? i}
                      className={cn('px-1 text-center text-xs', c && CELL_TONE[c])}
                    >
                      {c ? STATUS_CODES[c] : ''}
                    </TableCell>
                  ))}
                  <TableCell className="text-right tabular-nums">{row.present}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.late}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.absent}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.onLeave}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.missingCheckOut}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.pending}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
