import { RiAddLine, RiGroupLine, RiMore2Line } from '@remixicon/react';
import { useState } from 'react';
import { Link } from 'react-router';
import { WORK_UNITS, WORK_UNIT_LABELS, type WorkUnit } from '@shared/enums';
import type { EmployeeView } from '@shared/schemas/employees';
import {
  Button,
  ConfirmDialog,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  PageHeader,
  Select,
  StatusBadge,
  linkClass,
  toast,
  type Column,
  type SelectOption,
} from '@ui';
import { showError } from '../../../lib/errors';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { EmployeeFormDialog, WORK_UNIT_OPTIONS } from '../components/employee-form-dialog';
import { useEmployees, useSaveEmployee } from '../queries';

const PAGE_SIZE = 25;
type StatusFilter = 'ALL' | 'true' | 'false';
const STATUS_OPTIONS: SelectOption<StatusFilter>[] = [
  { value: 'ALL', label: 'Any status' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];
const UNIT_FILTER: SelectOption<WorkUnit | 'ALL'>[] = [{ value: 'ALL', label: 'All units' }, ...WORK_UNIT_OPTIONS];
type Open = { kind: 'edit' | 'toggle'; employee: EmployeeView } | { kind: 'create' } | null;

function columns(onAction: (kind: 'edit' | 'toggle', e: EmployeeView) => void): Column<EmployeeView>[] {
  return [
    { key: 'code', header: 'Code', className: 'whitespace-nowrap', cell: (e) => <span className="font-mono text-xs">{e.code}</span> },
    {
      key: 'name',
      header: 'Employee',
      cell: (e) => (
        <div className="flex flex-col">
          <span className="font-semibold">{e.name}</span>
          <span className="text-xs text-muted-foreground">{e.designation}</span>
        </div>
      ),
    },
    { key: 'unit', header: 'Works in', cell: (e) => WORK_UNIT_LABELS[e.workUnit] },
    { key: 'phone', header: 'Phone', className: 'whitespace-nowrap tabular-nums', cell: (e) => e.phone },
    { key: 'manager', header: 'Manager', cell: (e) => e.manager?.name ?? '—' },
    {
      key: 'assets',
      header: 'Assets held',
      align: 'right',
      cell: (e) =>
        e.assets.length > 0 ? (
          <Link to={`/assets?holderId=${e.id}`} className={linkClass}>
            {e.assets.length}
          </Link>
        ) : (
          '—'
        ),
    },
    { key: 'status', header: 'Status', cell: (e) => <StatusBadge status={e.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
    {
      key: 'actions',
      header: '',
      className: 'w-12',
      cell: (e) => (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon" aria-label={`Actions for ${e.name}`}>
                <RiMore2Line size={16} />
              </Button>
            }
          />
          <DropdownMenuContent>
            <DropdownMenuItem onClick={() => onAction('edit', e)}>Edit</DropdownMenuItem>
            <DropdownMenuItem onClick={() => onAction('toggle', e)}>{e.isActive ? 'Deactivate' : 'Activate'}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];
}

/** HR → Employees (Admin). Built in M4 so assets can be given to someone; attendance and leave come in M5. */
export function EmployeesPage() {
  const params = useListParams<'q' | 'workUnit' | 'active'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const workUnit = WORK_UNITS.find((u) => u === params.get('workUnit'));
  const active = STATUS_OPTIONS.find((o) => o.value !== 'ALL' && o.value === params.get('active'))?.value;
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const list = useEmployees({ page: params.page, limit: PAGE_SIZE, q, workUnit, active: active === 'true' || active === 'false' ? active : undefined });
  const save = useSaveEmployee();
  const toggling = open?.kind === 'toggle' ? open.employee : null;
  const filtered = q !== '' || workUnit !== undefined || active !== undefined;
  const held = toggling?.isActive ? toggling.assets : [];

  return (
    <>
      <PageHeader
        title="Employees"
        description="Everyone on staff. Attendance, leave and payroll build on this list."
        actions={
          <Button onClick={() => setOpen({ kind: 'create' })}>
            <RiAddLine size={18} />
            Add employee
          </Button>
        }
      />
      <DataTable
        columns={columns((kind, employee) => setOpen({ kind, employee }))}
        rows={list.data?.rows ?? []}
        rowKey={(e) => e.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search name, phone or code' }}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter by unit"
              className="w-40"
              value={workUnit ?? 'ALL'}
              options={UNIT_FILTER}
              onValueChange={(value) => params.update({ workUnit: value === 'ALL' ? undefined : value })}
            />
            <Select
              aria-label="Filter by status"
              className="w-36"
              value={active ?? 'ALL'}
              options={STATUS_OPTIONS}
              onValueChange={(value) => params.update({ active: value === 'ALL' ? undefined : value })}
            />
          </div>
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiGroupLine size={32} />}
            title={filtered ? 'No employees match' : 'No employees yet'}
            message={filtered ? 'Try another search or filter.' : 'Add your staff to give them assets, and later attendance and leave.'}
          />
        }
      />

      {open?.kind === 'create' || open?.kind === 'edit' ? <EmployeeFormDialog employee={open.kind === 'edit' ? open.employee : null} onClose={close} /> : null}

      <ConfirmDialog
        open={toggling !== null}
        onOpenChange={(isOpen) => !isOpen && close()}
        title={toggling?.isActive ? `Deactivate ${toggling.name}?` : `Activate ${toggling?.name ?? 'this employee'}?`}
        description={
          held.length > 0 ? (
            <>
              They still hold {held.length === 1 ? 'an asset' : `${String(held.length)} assets`}:{' '}
              {held.map((a) => `${a.tagNo} ${a.name}`).join(', ')}. Return {held.length === 1 ? 'it' : 'them'} on the Assets page.
            </>
          ) : toggling?.isActive ? (
            'They no longer show when giving out assets. Their history stays.'
          ) : (
            'They show when giving out assets again.'
          )
        }
        confirmLabel={toggling?.isActive ? 'Deactivate' : 'Activate'}
        destructive={held.length > 0}
        pending={save.isPending}
        onConfirm={() => {
          if (!toggling) return;
          save.mutate(
            { id: toggling.id, input: { isActive: !toggling.isActive } },
            {
              onSuccess: () => {
                close();
                toast.success('Employee saved');
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />
    </>
  );
}
