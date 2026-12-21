import { RiMoneyDollarCircleLine } from '@remixicon/react';
import { useState } from 'react';
import { formatBizDate } from '@shared/dates';
import type { SalaryStructureView } from '@shared/schemas/payroll';
import { toPaisa } from '@shared/units';
import { Badge, Button, DataTable, EmptyState, Money, type Column } from '@ui';
import { useStructures } from '../queries';
import { StructureDialog } from './structure-dialog';

const money = (v: string) => <Money paisa={toPaisa(v.replace('-', ''))} />;

/** Payroll → Salaries: every employee and their pay (FR-B6-02). */
export function StructuresTable() {
  const structures = useStructures();
  const [editing, setEditing] = useState<SalaryStructureView | null>(null);
  const columns: Column<SalaryStructureView>[] = [
    {
      key: 'employee',
      header: 'Employee',
      cell: (r) => (
        <div className="flex flex-col">
          <span className="flex items-center gap-2 font-semibold">
            {r.employee.name}
            {r.employee.isActive ? null : <Badge tone="neutral">Inactive</Badge>}
          </span>
          <span className="text-xs text-muted-foreground">
            <span className="font-mono">{r.employee.code}</span> · {r.employee.designation}
          </span>
        </div>
      ),
    },
    {
      key: 'basic',
      header: 'Basic',
      align: 'right',
      cell: (r) => (r.structure ? money(r.structure.basic) : '—'),
    },
    {
      key: 'gross',
      header: 'Gross',
      align: 'right',
      cell: (r) => (r.structure ? money(r.structure.gross) : '—'),
    },
    {
      key: 'net',
      header: 'After deductions',
      align: 'right',
      cell: (r) => (r.structure ? money(r.structure.net) : '—'),
    },
    {
      key: 'from',
      header: 'Since',
      className: 'whitespace-nowrap tabular-nums',
      cell: (r) =>
        r.structure ? (
          formatBizDate(r.structure.effectiveFrom)
        ) : (
          <span className="text-muted-foreground">No salary set</span>
        ),
    },
    {
      key: 'actions',
      header: '',
      className: 'w-24',
      cell: (r) => (
        <Button
          variant="outline"
          size="sm"
          aria-label={`Set salary for ${r.employee.name}`}
          onClick={() => setEditing(r)}
        >
          {r.structure ? 'Edit' : 'Set salary'}
        </Button>
      ),
    },
  ];
  return (
    <>
      <DataTable
        columns={columns}
        rows={structures.data ?? []}
        rowKey={(r) => r.employee.id}
        loading={structures.isPending}
        empty={
          <EmptyState
            icon={<RiMoneyDollarCircleLine size={32} />}
            title="No employees yet"
            message="Add employees in HR → Employees first."
          />
        }
      />
      {editing ? <StructureDialog row={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
