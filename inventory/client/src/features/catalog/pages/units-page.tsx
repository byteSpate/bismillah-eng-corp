import { RiAddLine, RiRulerLine } from '@remixicon/react';
import { useState } from 'react';
import type { UnitView } from '@shared/schemas/catalog';
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  PageHeader,
  StatusBadge,
  toast,
  type Column,
} from '@ui';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { CatalogTabs } from '../components/catalog-tabs';
import { UnitDialog } from '../components/unit-dialog';
import { MasterActions, type MasterAction } from '../components/master-actions';
import { useDeleteUnit, useSaveUnit, useUnits } from '../queries';

type Open = { kind: MasterAction; row: UnitView } | { kind: 'create' } | null;

export function UnitsPage() {
  const { can } = useAuth();
  const canWrite = can('products.write');
  const list = useUnits();
  const save = useSaveUnit();
  const remove = useDeleteUnit();
  const [open, setOpen] = useState<Open>(null);
  const [search, setSearch] = useState('');
  const close = () => setOpen(null);
  const needle = search.trim().toLowerCase();
  const rows = (list.data ?? []).filter(
    (u) => u.name.toLowerCase().includes(needle) || u.shortName.toLowerCase().includes(needle),
  );
  const toggling = open?.kind === 'toggle' ? open.row : null;
  const deleting = open?.kind === 'delete' ? open.row : null;

  const columns: Column<UnitView>[] = [
    { key: 'name', header: 'Name', cell: (c) => <span className="font-semibold">{c.name}</span> },
    { key: 'short', header: 'Short name', cell: (u) => u.shortName },
    { key: 'decimals', header: 'Decimals', cell: (u) => (u.allowDecimals ? 'Allowed' : 'Whole numbers') },
    {
      key: 'products',
      header: 'Products',
      align: 'right',
      cell: (c) => <span className="tabular-nums">{c.productCount}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (c) => <StatusBadge status={c.isActive ? 'ACTIVE' : 'INACTIVE'} />,
    },
    ...(canWrite
      ? [
          {
            key: 'actions',
            header: '',
            className: 'w-12',
            cell: (c: UnitView) => (
              <MasterActions
                name={c.name}
                isActive={c.isActive}
                productCount={c.productCount}
                onAction={(kind) => setOpen({ kind, row: c })}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <CatalogTabs />
      <PageHeader
        title="Units"
        description="How products are counted. A unit that allows decimals takes quantities like 12.5."
        actions={
          canWrite ? (
            <Button onClick={() => setOpen({ kind: 'create' })}>
              <RiAddLine size={18} />
              Add unit
            </Button>
          ) : null
        }
      />
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(c) => c.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search units' }}
        empty={
          <EmptyState
            icon={<RiRulerLine size={32} />}
            title={needle ? 'No units match' : 'No units yet'}
            message={needle ? 'Try another name.' : 'Add the units your products are counted in.'}
          />
        }
      />

      {open?.kind === 'create' || open?.kind === 'edit' ? (
        <UnitDialog unit={open.kind === 'edit' ? open.row : null} onClose={close} />
      ) : null}

      <ConfirmDialog
        open={toggling !== null}
        onOpenChange={(isOpen) => !isOpen && close()}
        title={
          toggling?.isActive ? `Deactivate ${toggling.name}?` : `Activate ${toggling?.name ?? 'this unit'}?`
        }
        description={
          toggling?.isActive
            ? 'It stays on its products but can’t be chosen for new or edited products.'
            : 'It can be chosen for products again.'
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
                toast.success('Unit saved');
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(isOpen) => !isOpen && close()}
        title={`Delete ${deleting?.name ?? 'this unit'}?`}
        description="No product uses it. This can’t be undone."
        confirmLabel="Delete unit"
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          if (!deleting) return;
          remove.mutate(deleting.id, {
            onSuccess: () => {
              close();
              toast.success('Unit deleted');
            },
            onError: (err) => showError(err),
          });
        }}
      />
    </>
  );
}
