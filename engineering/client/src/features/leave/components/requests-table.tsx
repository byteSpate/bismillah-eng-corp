import { RiCalendarCheckLine, RiMore2Line } from '@remixicon/react';
import { useState } from 'react';
import { LEAVE_STATUSES, type LeaveRequestView, type LeaveStatus } from '@shared/schemas/leave';
import {
  Button,
  ConfirmDialog,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Select,
  toast,
  type Column,
} from '@ui';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { daysText, LeaveStatusBadge, spanText } from '../format';
import { useDecideLeave, useLeaveList } from '../queries';
import { RejectLeaveDialog } from './reject-leave-dialog';

const STATUS_LABELS: Record<LeaveStatus, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
};
type Filter = LeaveStatus | 'ALL';
const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: 'ALL', label: 'All requests' },
  ...LEAVE_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] })),
];

/**
 * Leave requests. `mine`: the signed-in person's own (cancel while pending). Otherwise the team
 * (Manager) or everyone (Admin): approve or reject, never their own; Admin also cancels approved leave.
 */
export function RequestsTable({ mine = false }: { mine?: boolean }) {
  const { can, user } = useAuth();
  const isAdmin = can('leave.all');
  const [filter, setFilter] = useState<Filter>(mine ? 'ALL' : 'PENDING');
  const [page, setPage] = useState(1);
  const [rejecting, setRejecting] = useState<LeaveRequestView | null>(null);
  const [cancelling, setCancelling] = useState<LeaveRequestView | null>(null);
  const list = useLeaveList({ mine, status: filter === 'ALL' ? undefined : filter, page });
  const decide = useDecideLeave();
  const own = (r: LeaveRequestView) => user?.employeeId === r.employee.id;

  const approve = (r: LeaveRequestView) =>
    decide.mutate(
      { id: r.id, action: 'approve' },
      {
        onSuccess: () => toast.success(`${r.employee.name}'s leave approved`),
        onError: (err) => showError(err),
      },
    );

  const columns: Column<LeaveRequestView>[] = [
    ...(mine
      ? []
      : [
          {
            key: 'employee',
            header: 'Employee',
            cell: (r: LeaveRequestView) => (
              <div className="flex flex-col">
                <span className="font-semibold">{r.employee.name}</span>
                <span className="font-mono text-xs text-muted-foreground">{r.employee.code}</span>
              </div>
            ),
          },
        ]),
    { key: 'type', header: 'Type', cell: (r) => r.leaveType.name },
    { key: 'dates', header: 'Dates', className: 'tabular-nums', cell: (r) => spanText(r) },
    {
      key: 'days',
      header: 'Days',
      className: 'text-right tabular-nums',
      cell: (r) => daysText(r.chargedDays),
    },
    { key: 'status', header: 'Status', cell: (r) => <LeaveStatusBadge status={r.status} /> },
    {
      key: 'note',
      header: mine ? 'Note' : 'Reason',
      cell: (r) => <span className="text-muted-foreground">{(mine ? r.decisionNote : r.reason) ?? ''}</span>,
    },
    {
      key: 'actions',
      header: '',
      className: 'w-12',
      cell: (r) => {
        const canDecide = !mine && r.status === 'PENDING' && !own(r);
        const canCancel = (r.status === 'PENDING' && own(r)) || (isAdmin && r.status === 'APPROVED');
        if (!canDecide && !canCancel) return null;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Actions for ${r.employee.name}, ${spanText(r)}`}
                >
                  <RiMore2Line size={16} />
                </Button>
              }
            />
            <DropdownMenuContent>
              {canDecide ? <DropdownMenuItem onClick={() => approve(r)}>Approve</DropdownMenuItem> : null}
              {canDecide ? <DropdownMenuItem onClick={() => setRejecting(r)}>Reject</DropdownMenuItem> : null}
              {canCancel ? (
                <DropdownMenuItem onClick={() => setCancelling(r)}>Cancel leave</DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  return (
    <>
      <DataTable
        columns={columns}
        rows={list.data?.rows ?? []}
        rowKey={(r) => r.id}
        loading={list.isPending}
        toolbar={
          <Select
            aria-label="Show"
            className="w-48"
            value={filter}
            options={FILTERS}
            onValueChange={(v) => {
              setFilter(v);
              setPage(1);
            }}
          />
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: setPage } : undefined}
        empty={
          <EmptyState
            icon={<RiCalendarCheckLine size={32} />}
            title={filter === 'PENDING' ? 'Nothing waiting' : 'No leave requests'}
            message={mine ? 'Apply for leave and it shows here.' : 'Requests from your team show here.'}
          />
        }
      />
      {rejecting ? <RejectLeaveDialog request={rejecting} onClose={() => setRejecting(null)} /> : null}
      {cancelling ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setCancelling(null)}
          title={`Cancel ${spanText(cancelling)}?`}
          description={
            cancelling.status === 'APPROVED'
              ? `${daysText(cancelling.chargedDays)} go back to ${cancelling.employee.name}'s balance and the days stop showing On leave.`
              : 'The request is withdrawn.'
          }
          confirmLabel="Cancel leave"
          destructive
          pending={decide.isPending}
          onConfirm={() =>
            decide.mutate(
              { id: cancelling.id, action: 'cancel' },
              {
                onSuccess: () => {
                  toast.success('Leave cancelled');
                  setCancelling(null);
                },
                onError: (err) => showError(err),
              },
            )
          }
        />
      ) : null}
    </>
  );
}
