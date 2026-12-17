import { RiAddLine, RiDownload2Line, RiMore2Line, RiTruckLine, RiUpload2Line } from '@remixicon/react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { SupplierView } from '@shared/schemas/parties';
import { toPaisa } from '@shared/units';
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  ImportDialog,
  Money,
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
import { suppliersApi } from '../api';
import { SupplierFormDialog } from '../components/supplier-form-dialog';
import { useImportSuppliers, useSaveSupplier, useSuppliers } from '../queries';

const PAGE_SIZE = 25;
type StatusFilter = 'ALL' | 'true' | 'false';
const STATUS_OPTIONS: SelectOption<StatusFilter>[] = [
  { value: 'ALL', label: 'Any status' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];
type KindFilter = 'ALL' | 'true' | 'false';
const KIND_OPTIONS: SelectOption<KindFilter>[] = [
  { value: 'ALL', label: 'Suppliers and subcontractors' },
  { value: 'false', label: 'Suppliers' },
  { value: 'true', label: 'Subcontractors' },
];
type Action = 'edit' | 'toggle';
type Open = { kind: Action; supplier: SupplierView } | { kind: 'create' } | { kind: 'import' } | null;

function columns(onAction: (a: Action, s: SupplierView) => void): Column<SupplierView>[] {
  return [
    { key: 'code', header: 'Code', className: 'whitespace-nowrap', cell: (s) => <span className="font-mono text-xs">{s.code}</span> },
    {
      key: 'name',
      header: 'Supplier',
      cell: (s) => (
        <div className="flex flex-col">
          <Link to={`/suppliers/${s.id}`} className={linkClass}>
            {s.name}
          </Link>
          {s.address ? <span className="text-xs text-muted-foreground">{s.address}</span> : null}
        </div>
      ),
    },
    {
      key: 'kind',
      header: 'Kind',
      cell: (s) => <Badge tone={s.isSubcontractor ? 'info' : 'neutral'}>{s.isSubcontractor ? 'Subcontractor' : 'Supplier'}</Badge>,
    },
    { key: 'phone', header: 'Phone', className: 'whitespace-nowrap tabular-nums', cell: (s) => s.phone ?? '—' },
    { key: 'balance', header: 'We owe', align: 'right', cell: (s) => <Money paisa={toPaisa(s.balance)} /> },
    { key: 'status', header: 'Status', cell: (s) => <StatusBadge status={s.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
    {
      key: 'actions',
      header: '',
      className: 'w-12',
      cell: (s) => (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon" aria-label={`Actions for ${s.name}`}>
                <RiMore2Line size={16} />
              </Button>
            }
          />
          <DropdownMenuContent>
            <DropdownMenuItem onClick={() => onAction('edit', s)}>Edit</DropdownMenuItem>
            <DropdownMenuItem onClick={() => onAction('toggle', s)}>
              {s.isActive ? 'Deactivate' : 'Activate'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];
}

/** Engineering suppliers and subcontractors (FR-B7-01). Admin only. */
export function SuppliersPage() {
  const params = useListParams<'q' | 'active' | 'subcontractor'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const active = STATUS_OPTIONS.find((o) => o.value !== 'ALL' && o.value === params.get('active'))?.value;
  const kind = KIND_OPTIONS.find((o) => o.value !== 'ALL' && o.value === params.get('subcontractor'))?.value;
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);

  const list = useSuppliers({
    page: params.page,
    limit: PAGE_SIZE,
    q,
    active: active === 'true' || active === 'false' ? active : undefined,
    subcontractor: kind === 'true' || kind === 'false' ? kind : undefined,
  });
  const save = useSaveSupplier();
  const importRun = useImportSuppliers();
  const toggling = open?.kind === 'toggle' ? open.supplier : null;
  const filtered = q !== '' || active !== undefined || kind !== undefined;

  return (
    <>
      <PageHeader
        title="Suppliers"
        description="Who we buy from and who works on our jobs. What we owe them comes from bills and payments."
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                suppliersApi.exportFile().catch((err: unknown) => showError(err));
              }}
            >
              <RiDownload2Line size={18} />
              Export
            </Button>
            <Button variant="outline" onClick={() => setOpen({ kind: 'import' })}>
              <RiUpload2Line size={18} />
              Import
            </Button>
            <Button onClick={() => setOpen({ kind: 'create' })}>
              <RiAddLine size={18} />
              Add supplier
            </Button>
          </>
        }
      />
      <DataTable
        columns={columns((action, supplier) => setOpen({ kind: action, supplier }))}
        rows={list.data?.rows ?? []}
        rowKey={(s) => s.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search name, phone or code' }}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter by kind"
              className="w-60"
              value={kind ?? 'ALL'}
              options={KIND_OPTIONS}
              onValueChange={(value) => params.update({ subcontractor: value === 'ALL' ? undefined : value })}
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
            icon={<RiTruckLine size={32} />}
            title={filtered ? 'No suppliers match' : 'No suppliers yet'}
            message={filtered ? 'Try another search or filter.' : 'Add suppliers one by one or import them from Excel.'}
          />
        }
      />

      {open?.kind === 'create' || open?.kind === 'edit' ? (
        <SupplierFormDialog supplier={open.kind === 'edit' ? open.supplier : null} onClose={close} />
      ) : null}
      {open?.kind === 'import' ? (
        <ImportDialog
          title="Import suppliers from Excel"
          description="Fill in the template and upload it. We check every row first; nothing is saved until you import. A row with a code updates that supplier."
          noun="suppliers"
          run={(file, commit) => importRun.mutateAsync({ file, commit })}
          onDownloadTemplate={() => {
            suppliersApi.template().catch((err: unknown) => showError(err));
          }}
          onImported={(r) => {
            toast.success(`Imported ${r.toCreate} new and ${r.toUpdate} updated suppliers`);
            close();
          }}
          onError={(err) => showError(err)}
          onClose={close}
        />
      ) : null}

      <ConfirmDialog
        open={toggling !== null}
        onOpenChange={(isOpen) => !isOpen && close()}
        title={toggling?.isActive ? `Deactivate ${toggling.name}?` : `Activate ${toggling?.name ?? 'this supplier'}?`}
        description={
          toggling?.isActive
            ? 'They no longer show when picking a supplier for a new PO. What we owe them and their history stay.'
            : 'They show when picking a supplier again.'
        }
        confirmLabel={toggling?.isActive ? 'Deactivate' : 'Activate'}
        pending={save.isPending}
        onConfirm={() => {
          if (!toggling) return;
          save.mutate(
            { id: toggling.id, input: { isActive: !toggling.isActive } },
            {
              onSuccess: () => {
                close();
                toast.success('Supplier saved');
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />
    </>
  );
}
