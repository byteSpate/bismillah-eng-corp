import { RiAddLine, RiCalendarLine } from '@remixicon/react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { formatBizDate, todayBizDate } from '@shared/dates';
import type { RunSummary } from '@shared/schemas/payroll';
import { toPaisa } from '@shared/units';
import {
  Button,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Money,
  StatusBadge,
  linkClass,
  toast,
  type Column,
} from '@ui';
import { ApiError } from '../../../lib/http';
import { showError } from '../../../lib/errors';
import { monthText } from '../../attendance/format';
import { useOpenRun, useRuns } from '../queries';

const COLUMNS: Column<RunSummary>[] = [
  {
    key: 'month',
    header: 'Month',
    cell: (r) => (
      <Link to={`/payroll/${r.id}`} className={linkClass}>
        {monthText(r.month)}
      </Link>
    ),
  },
  { key: 'state', header: 'Status', cell: (r) => <StatusBadge status={r.state} /> },
  { key: 'people', header: 'Employees', align: 'right', cell: (r) => String(r.lineCount) },
  {
    key: 'net',
    header: 'Net pay',
    align: 'right',
    cell: (r) => <Money paisa={toPaisa(r.totalNet.replace('-', ''))} />,
  },
  {
    key: 'paid',
    header: 'Paid',
    className: 'whitespace-nowrap tabular-nums',
    cell: (r) =>
      r.paidAt ? `${formatBizDate(r.paidAt.slice(0, 10))}${r.expenseNo ? ` · ${r.expenseNo}` : ''}` : '—',
  },
];

function OpenMonthDialog({ onClose }: { onClose: () => void }) {
  const open = useOpenRun();
  const navigate = useNavigate();
  const [month, setMonth] = useState(todayBizDate().slice(0, 7));
  const [error, setError] = useState<string | undefined>();
  const submit = () =>
    open.mutate(month, {
      onSuccess: (run) => {
        toast.success(`${monthText(run.month)} opened`);
        void navigate(`/payroll/${run.id}`);
      },
      onError: (err) => {
        if (err instanceof ApiError && err.details[0]) setError(err.details[0].message);
        showError(err);
      },
    });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogTitle>Open a month</DialogTitle>
        <DialogDescription>Pulls in attendance and leave for everyone with a salary.</DialogDescription>
        <Field label="Month" htmlFor="run-month" error={error}>
          <Input
            id="run-month"
            type="month"
            max={todayBizDate().slice(0, 7)}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={open.isPending || !month} onClick={submit}>
            {open.isPending ? 'Opening…' : 'Open month'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Payroll → Months: every run, newest first (FR-B6-04: past months stay readable). */
export function RunsTable() {
  const runs = useRuns();
  const [opening, setOpening] = useState(false);
  return (
    <>
      <DataTable
        columns={COLUMNS}
        rows={runs.data ?? []}
        rowKey={(r) => r.id}
        loading={runs.isPending}
        toolbar={
          <Button onClick={() => setOpening(true)}>
            <RiAddLine size={16} /> Open month
          </Button>
        }
        empty={
          <EmptyState
            icon={<RiCalendarLine size={32} />}
            title="No months yet"
            message="Set salaries, then open a month."
          />
        }
      />
      {opening ? <OpenMonthDialog onClose={() => setOpening(false)} /> : null}
    </>
  );
}
