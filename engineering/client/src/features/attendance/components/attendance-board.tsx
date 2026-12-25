import { RiAddLine, RiCheckDoubleLine, RiMore2Line, RiTimeLine } from '@remixicon/react';
import { useState } from 'react';
import { formatBizDate, todayBizDate } from '@shared/dates';
import type { AttendanceView } from '@shared/schemas/attendance';
import {
  Badge,
  Button,
  Checkbox,
  DataTable,
  DatePicker,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Select,
  StatusBadge,
  toast,
  type Column,
} from '@ui';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { durationText, timeText } from '../format';
import { useApprove, useApproveBulk, useAttendanceList } from '../queries';
import { DayDialog } from './day-dialog';
import { RejectDialog } from './reject-dialog';

const FILTERS = [
  { value: 'ALL', label: 'Everyone' },
  { value: 'PENDING', label: 'Pending approval' },
  { value: 'LATE', label: 'Late' },
  { value: 'ABSENT', label: 'Absent' },
  { value: 'MISSING', label: 'Missing check-out' },
] as const;
type Filter = (typeof FILTERS)[number]['value'];

/**
 * The daily list (FR-B4-05, app-flow.md §6.3): Admin sees everyone and corrects, a Manager sees the
 * team and approves. Nobody approves their own day (the server says so if they try).
 */
export function AttendanceBoard() {
  const { can, user } = useAuth();
  const isAdmin = can('attendance.all');
  const [date, setDate] = useState(todayBizDate());
  const [filter, setFilter] = useState<Filter>('ALL');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<AttendanceView | 'new' | null>(null);
  const [rejecting, setRejecting] = useState<AttendanceView | null>(null);
  const list = useAttendanceList({
    date,
    approval: filter === 'PENDING' ? 'PENDING' : undefined,
    status: filter === 'LATE' || filter === 'ABSENT' ? filter : undefined,
    missingCheckOut: filter === 'MISSING',
  });
  const approve = useApprove();
  const bulk = useApproveBulk();
  const rows = list.data?.rows ?? [];
  const mine = (d: AttendanceView) => user?.employeeId === d.employee.id;
  const decidable = rows.filter((d) => d.id !== null && d.approval === 'PENDING' && !mine(d));

  const toggle = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const columns: Column<AttendanceView>[] = [
    {
      key: 'pick',
      header: '',
      className: 'w-10',
      cell: (d) =>
        d.id && d.approval === 'PENDING' && !mine(d) ? (
          <Checkbox
            aria-label={`Pick ${d.employee.name}`}
            checked={picked.has(d.id)}
            onCheckedChange={(on) => d.id && toggle(d.id, on)}
          />
        ) : null,
    },
    {
      key: 'employee',
      header: 'Employee',
      cell: (d) => (
        <div className="flex flex-col">
          <span className="font-semibold">{d.employee.name}</span>
          <span className="text-xs text-muted-foreground">
            <span className="font-mono">{d.employee.code}</span> · {d.employee.designation}
          </span>
        </div>
      ),
    },
    { key: 'in', header: 'In', className: 'tabular-nums', cell: (d) => timeText(d.checkInAt) },
    { key: 'out', header: 'Out', className: 'tabular-nums', cell: (d) => timeText(d.checkOutAt) },
    {
      key: 'worked',
      header: 'Worked',
      className: 'tabular-nums',
      cell: (d) => durationText(d.workedMinutes),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (d) =>
        d.status ? (
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <StatusBadge status={d.status} />
            {d.lateMinutes > 0 ? (
              <span className="text-xs text-warning">{durationText(d.lateMinutes)}</span>
            ) : null}
            {d.approval !== 'NOT_REQUIRED' ? <StatusBadge status={d.approval} /> : null}
            {d.missingCheckOut ? <Badge tone="warning">Missing check-out</Badge> : null}
          </div>
        ) : (
          <span className="text-muted-foreground">
            {d.dayKind === 'WORKDAY' ? 'No record yet' : <StatusBadge status={d.dayKind} />}
          </span>
        ),
    },
    {
      key: 'actions',
      header: '',
      className: 'w-12',
      cell: (d) => {
        const canDecide = d.id !== null && d.approval === 'PENDING' && !mine(d);
        if (!canDecide && !isAdmin) return null;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon" aria-label={`Actions for ${d.employee.name}`}>
                  <RiMore2Line size={16} />
                </Button>
              }
            />
            <DropdownMenuContent>
              {canDecide && d.id ? (
                <DropdownMenuItem
                  onClick={() =>
                    approve.mutate(d.id ?? '', {
                      onSuccess: () => toast.success(`${d.employee.name} approved`),
                      onError: (err) => showError(err),
                    })
                  }
                >
                  Approve
                </DropdownMenuItem>
              ) : null}
              {canDecide ? <DropdownMenuItem onClick={() => setRejecting(d)}>Reject</DropdownMenuItem> : null}
              {isAdmin ? (
                <DropdownMenuItem onClick={() => setEditing(d)}>
                  {d.id ? 'Correct' : 'Enter day'}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  const approvePicked = () => {
    const ids = [...picked].filter((id) => decidable.some((d) => d.id === id));
    bulk.mutate(ids, {
      onSuccess: (r) => {
        setPicked(new Set());
        toast.success(
          `${String(r.approved)} approved${r.skipped ? `, ${String(r.skipped)} already decided` : ''}`,
        );
      },
      onError: (err) => showError(err),
    });
  };

  return (
    <>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(d) => d.employee.id}
        loading={list.isPending}
        toolbar={
          <>
            <DatePicker
              aria-label="Date"
              className="w-44"
              value={date}
              max={todayBizDate()}
              onValueChange={(v) => {
                setDate(v || todayBizDate());
                setPicked(new Set());
              }}
            />
            <Select
              aria-label="Show"
              className="w-48"
              value={filter}
              options={FILTERS}
              onValueChange={(v) => setFilter(v)}
            />
            <div className="ml-auto flex gap-2">
              {decidable.length > 0 ? (
                <Button
                  variant="outline"
                  onClick={() =>
                    setPicked(
                      picked.size === decidable.length
                        ? new Set()
                        : new Set(decidable.flatMap((d) => (d.id ? [d.id] : []))),
                    )
                  }
                >
                  {picked.size === decidable.length ? 'Clear' : 'Pick all pending'}
                </Button>
              ) : null}
              {picked.size > 0 ? (
                <Button disabled={bulk.isPending} onClick={approvePicked}>
                  <RiCheckDoubleLine size={18} />
                  Approve {picked.size}
                </Button>
              ) : null}
              {isAdmin ? (
                <Button variant="outline" onClick={() => setEditing('new')}>
                  <RiAddLine size={18} />
                  Enter a day
                </Button>
              ) : null}
            </div>
          </>
        }
        empty={
          <EmptyState
            icon={<RiTimeLine size={32} />}
            title={`Nobody to show for ${formatBizDate(date)}`}
            message="Try another date or filter."
          />
        }
      />
      {editing ? (
        <DayDialog
          day={
            editing === 'new'
              ? null
              : editing.id
                ? editing
                : { employee: editing.employee, date: editing.date }
          }
          onClose={() => setEditing(null)}
        />
      ) : null}
      {rejecting ? <RejectDialog day={rejecting} onClose={() => setRejecting(null)} /> : null}
    </>
  );
}
