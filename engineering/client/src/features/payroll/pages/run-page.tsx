import { RiCheckLine, RiFilePdf2Line, RiFileExcel2Line, RiMore2Line, RiRefreshLine } from '@remixicon/react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { PAYMENT_METHOD_LABELS } from '@shared/enums';
import type { RunLineView } from '@shared/schemas/payroll';
import { toPaisa } from '@shared/units';
import {
  Button,
  ConfirmDialog,
  DataTable,
  Facts,
  Money,
  PageHeader,
  Skeleton,
  StatusBadge,
  toast,
  type Column,
} from '@ui';
import { showError } from '../../../lib/errors';
import { monthText } from '../../attendance/format';
import { payrollApi } from '../api';
import { AdjustDialog } from '../components/adjust-dialog';
import { MarkPaidDialog } from '../components/mark-paid-dialog';
import { useApproveRun, useRegenerate, useRun } from '../queries';

/** "-500.00" → a Money in danger colour. */
const money = (v: string) => <Money paisa={v.startsWith('-') ? -toPaisa(v.slice(1)) : toPaisa(v)} />;
const d = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const download = (p: Promise<void>) => {
  p.catch((err: unknown) => showError(err));
};

/** One month's payroll (FR-B6-03): check the lines, adjust, regenerate, approve, mark paid, print. */
export function RunPage() {
  const id = useParams().id ?? '';
  const run = useRun(id);
  const regenerate = useRegenerate();
  const approve = useApproveRun();
  const [adjusting, setAdjusting] = useState<RunLineView | null>(null);
  const [approving, setApproving] = useState(false);
  const [paying, setPaying] = useState(false);
  const r = run.data;
  if (!r) return <Skeleton className="h-64 w-full" />;
  const draft = r.state === 'DRAFT';

  const columns: Column<RunLineView>[] = [
    {
      key: 'employee',
      header: 'Employee',
      cell: (l) => (
        <div className="flex flex-col">
          <span className="font-semibold">{l.employee.name}</span>
          <span className="text-xs text-muted-foreground">
            <span className="font-mono">{l.employee.code}</span>
            {l.employedDays < r.daysInMonth
              ? ` · ${String(l.employedDays)} of ${String(r.daysInMonth)} days`
              : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'days',
      header: 'Present / absent / leave',
      className: 'whitespace-nowrap tabular-nums',
      cell: (l) =>
        `${d(l.presentDays)} / ${d(l.absentDays)} / ${d(l.paidLeaveDays + l.unpaidLeaveDays)}${l.unpaidLeaveDays ? ` (${d(l.unpaidLeaveDays)} unpaid)` : ''}`,
    },
    { key: 'gross', header: 'Gross', align: 'right', cell: (l) => money(l.gross) },
    { key: 'deductions', header: 'Deductions', align: 'right', cell: (l) => money(l.deductionsTotal) },
    { key: 'absence', header: 'Absence', align: 'right', cell: (l) => money(l.absenceDeduction) },
    {
      key: 'adjustment',
      header: 'Adjustment',
      align: 'right',
      cell: (l) => <span title={l.adjustmentNote ?? undefined}>{money(l.adjustment)}</span>,
    },
    {
      key: 'net',
      header: 'Net',
      align: 'right',
      cell: (l) => <span className="font-semibold">{money(l.net)}</span>,
    },
    {
      key: 'actions',
      header: '',
      className: 'w-12',
      cell: (l) =>
        draft ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Adjust ${l.employee.name}`}
            onClick={() => setAdjusting(l)}
          >
            <RiMore2Line size={16} />
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Payroll · ${monthText(r.month)}`}
        meta={<StatusBadge status={r.state} />}
        description={
          draft
            ? 'Check each line, adjust if needed, then approve.'
            : r.state === 'APPROVED'
              ? 'Approved: the lines are locked.'
              : 'Paid. This month can only be read.'
        }
        actions={
          <>
            {draft ? (
              <Button
                variant="outline"
                disabled={regenerate.isPending}
                onClick={() =>
                  regenerate.mutate(r.id, {
                    onSuccess: () => toast.success('Lines refreshed'),
                    onError: (err) => showError(err),
                  })
                }
              >
                <RiRefreshLine size={18} /> Regenerate
              </Button>
            ) : null}
            {draft ? (
              <Button onClick={() => setApproving(true)}>
                <RiCheckLine size={18} /> Approve
              </Button>
            ) : null}
            {r.state === 'APPROVED' ? <Button onClick={() => setPaying(true)}>Mark paid</Button> : null}
            <Button variant="outline" onClick={() => download(payrollApi.paySheet(r.id, r.month))}>
              <RiFilePdf2Line size={18} /> Pay sheet
            </Button>
            <Button variant="outline" onClick={() => download(payrollApi.payslips(r.id, r.month))}>
              <RiFilePdf2Line size={18} /> Pay slips
            </Button>
            <Button variant="outline" onClick={() => download(payrollApi.excel(r.id, r.month))}>
              <RiFileExcel2Line size={18} /> Excel
            </Button>
          </>
        }
      />
      {draft && (r.pendingApprovals > 0 || r.skipped.length > 0) ? (
        <div role="status" className="flex flex-col gap-1 rounded-lg border border-warning p-4 text-sm">
          {r.pendingApprovals > 0 ? (
            <p>{String(r.pendingApprovals)} check-ins this month are still pending; they count as present.</p>
          ) : null}
          {r.skipped.length > 0 ? (
            <p>No salary set, so left out: {r.skipped.map((e) => e.name).join(', ')}.</p>
          ) : null}
        </div>
      ) : null}
      <Facts
        items={[
          { label: 'Working days', value: String(r.workingDays) },
          { label: 'Employees', value: String(r.lineCount) },
          { label: 'Net pay', value: money(r.totalNet) },
          {
            label: 'Paid',
            value: r.paid ? `${formatBizDate(r.paid.date)} · ${PAYMENT_METHOD_LABELS[r.paid.method]}` : '—',
          },
          { label: 'Salary expense', value: r.expenseNo ?? '—' },
        ]}
      />
      <DataTable columns={columns} rows={r.lines} rowKey={(l) => l.employee.id} empty={null} />
      {adjusting ? <AdjustDialog runId={r.id} line={adjusting} onClose={() => setAdjusting(null)} /> : null}
      {paying ? <MarkPaidDialog run={r} onClose={() => setPaying(false)} /> : null}
      <ConfirmDialog
        open={approving}
        onOpenChange={(o) => !o && setApproving(false)}
        title={`Approve ${monthText(r.month)}?`}
        description="The lines are locked: no more adjustments or regenerating."
        confirmLabel="Approve"
        pending={approve.isPending}
        onConfirm={() =>
          approve.mutate(r.id, {
            onSuccess: () => {
              toast.success(`${monthText(r.month)} approved`);
              setApproving(false);
            },
            onError: (err) => showError(err),
          })
        }
      />
    </div>
  );
}
