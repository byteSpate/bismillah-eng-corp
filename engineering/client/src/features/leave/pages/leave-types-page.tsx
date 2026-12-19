import { useState } from 'react';
import { ACCRUAL_LABELS, type LeaveTypeView } from '@shared/schemas/leave';
import { RiFileList3Line } from '@remixicon/react';
import { Badge, Button, DataTable, EmptyState, PageHeader, type Column } from '@ui';
import { daysText } from '../format';
import { LeaveTypeDialog } from '../components/leave-type-dialog';
import { useLeaveTypes } from '../queries';

const quota = (t: LeaveTypeView): string =>
  t.accrualBasis === 'EARNED_BY_DAYS_WORKED'
    ? ACCRUAL_LABELS[t.accrualBasis]
    : t.isPaid
      ? `${daysText(t.annualQuota)} a year`
      : 'No limit';

/** Settings → Leave types (FR-B5-01): seeded per the Bangladesh Labour Act, edited by Admin. */
export function LeaveTypesPage() {
  const types = useLeaveTypes();
  const [editing, setEditing] = useState<LeaveTypeView | null>(null);
  const columns: Column<LeaveTypeView>[] = [
    {
      key: 'name',
      header: 'Type',
      cell: (t) => (
        <div className="flex items-center gap-2">
          <span className="font-semibold">{t.name}</span>
          {t.isActive ? null : <Badge tone="neutral">Not in use</Badge>}
          {t.isPaid ? null : <Badge tone="neutral">Unpaid</Badge>}
        </div>
      ),
    },
    { key: 'quota', header: 'Days', cell: quota },
    {
      key: 'rules',
      header: 'Rules',
      cell: (t) => (
        <span className="text-muted-foreground">
          {[
            t.allowsHalfDay ? 'half days' : 'whole days',
            t.allowsBackdating ? 'can be back-dated' : null,
            t.countsHolidays ? 'holidays count' : null,
            t.carryForwardPct > 0 ? `${String(t.carryForwardPct)}% carries over` : null,
            t.maxAccrual !== null ? `up to ${daysText(t.maxAccrual)}` : null,
            t.minServiceMonths > 0 ? `after ${String(t.minServiceMonths)} months` : null,
            t.genderRestriction === 'FEMALE'
              ? 'women only'
              : t.genderRestriction === 'MALE'
                ? 'men only'
                : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'w-20',
      cell: (t) => (
        <Button variant="outline" size="sm" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}>
          Edit
        </Button>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Leave types"
        description="Set per the Bangladesh Labour Act. Change them to match your policy."
      />
      <DataTable
        columns={columns}
        rows={types.data ?? []}
        rowKey={(t) => t.id}
        loading={types.isPending}
        empty={
          <EmptyState
            icon={<RiFileList3Line size={32} />}
            title="No leave types"
            message="Run the seed to add the Labour Act types."
          />
        }
      />
      {editing ? <LeaveTypeDialog type={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
