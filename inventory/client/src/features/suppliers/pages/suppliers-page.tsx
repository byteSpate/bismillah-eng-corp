import { RiAddLine, RiDownload2Line, RiMore2Line, RiTruckLine, RiUpload2Line } from '@remixicon/react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { SupplierView } from '@shared/schemas/parties';
import { toPaisa } from '@shared/units';
import {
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
import { useAuth } from '../../auth/auth-provider';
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
type Action = 'edit' | 'toggle';
type Open = { kind: Action; supplier: SupplierView } | { kind: 'create' } | { kind: 'import' } | null;

function columns(canWrite: boolean, onAction: (a: Action, s: SupplierView) => void): Column<SupplierView>[] {
  return [
    { key: 'code', header: 'Code', className: 'whitespace-nowrap', cell: (s) => <span className="font-mono text-xs">{s.code}</span> },
    {
      key: 'name',
      header: 'Supplier',
      cell: (s) => (
        <div className="flex flex-col">
          {canWrite ? (
            <Link to={`/suppliers/${s.id}`} className={linkClass}>
              {s.name}
            </Link>
          ) : (
            <span className="font-semibold">{s.name}</span>
          )}
          {s.address ? <span className="text-xs text-muted-foreground">{s.address}</span> : null}
        </div>
      ),
    },
    { key: 'phone', header: 'Phone', className: 'whitespace-nowrap tabular-nums', cell: (s) => s.phone ?? '—' },
    { key: 'balance', header: 'We owe', align: 'right', cell: (s) => <Money paisa={toPaisa(s.balance)} /> },
    { key: 'status', header: 'Status', cell: (s) => <StatusBadge status={s.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
    ...(canWrite
      ? [
          {
            key: 'actions',
            header: '',
            className: 'w-12',
            cell: (s: SupplierView) => (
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
        ]
      : []),
  ];
}

export function SuppliersPage() {
  const { can } = useAuth();
  const canWrite = can('purchases.write');
  const params = useListParams<'q' | 'active'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const active = STATUS_OPTIONS.find((o) => o.value !== 'ALL' && o.value === params.get('active'))?.value;
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);

  const list = useSuppliers({
    page: params.page,
    limit: PAGE_SIZE,
    q,
    active: active === 'true' || active === 'false' ? active : undefined,
  });
  const save = useSaveSupplier();
  const importRun = useImportSuppliers();
  const toggling = open?.kind === 'toggle' ? open.supplier : null;
  const filtered = q !== '' || active !== undefined;

  return (
    <>
      <PageHeader
        title="Suppliers"
        description="Who we buy from. What we owe them comes from purchases and payments."
        actions={
          canWrite ? (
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
          ) : null
        }
      />
      <DataTable
        columns={columns(canWrite, (kind, supplier) => setOpen({ kind, supplier }))}
        rows={list.data?.rows ?? []}
        rowKey={(s) => s.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search name, phone or code' }}
        toolbar={
          <Select
            aria-label="Filter by status"
            className="w-36"
            value={active ?? 'ALL'}
            options={STATUS_OPTIONS}
            onValueChange={(value) => params.update({ active: value === 'ALL' ? undefined : value })}
          />
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiTruckLine size={32} />}
            title={filtered ? 'No suppliers match' : 'No suppliers yet'}
            message={
              filtered ? 'Try another search or filter.' : canWrite ? 'Add suppliers one by one or import them from Excel.' : undefined
            }
          />
        }
      />

      {open?.kind === 'create' || open?.kind === 'edit' ? (
        <SupplierFormDialog supplier={open.kind === 'edit' ? open.supplier : null} onClose={close} />
      ) : null}
      {open?.kind === 'import' ? (
        <ImportDialog
          title="Import suppliers from Excel"
          description={
            can('opening.manage')
              ? 'Fill in the template and upload it. We check every row first; nothing is saved until you import. A row with a code updates that supplier.'
              : 'Fill in the template and upload it. A row with a code updates that supplier. Only Admin can fill in the opening payable.'
          }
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
            ? 'They no longer show in purchase search. What we owe them and their history stay.'
            : 'They show in purchase search again.'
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
