import { RiAddLine, RiPriceTag3Line } from '@remixicon/react';
import { useState } from 'react';
import type { CategoryView } from '@shared/schemas/catalog';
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
import { CategoryDialog } from '../components/category-dialog';
import { MasterActions, type MasterAction } from '../components/master-actions';
import { useCategories, useDeleteCategory, useSaveCategory } from '../queries';

type Open = { kind: MasterAction; row: CategoryView } | { kind: 'create' } | null;

export function CategoriesPage() {
  const { can } = useAuth();
  const canWrite = can('products.write');
  const list = useCategories();
  const save = useSaveCategory();
  const remove = useDeleteCategory();
  const [open, setOpen] = useState<Open>(null);
  const [search, setSearch] = useState('');
  const close = () => setOpen(null);
  const needle = search.trim().toLowerCase();
  const rows = (list.data ?? []).filter((c) => c.name.toLowerCase().includes(needle));
  const toggling = open?.kind === 'toggle' ? open.row : null;
  const deleting = open?.kind === 'delete' ? open.row : null;

  const columns: Column<CategoryView>[] = [
    { key: 'name', header: 'Name', cell: (c) => <span className="font-semibold">{c.name}</span> },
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
            cell: (c: CategoryView) => (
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
        title="Categories"
        description="Group products for search, filters and reports."
        actions={
          canWrite ? (
            <Button onClick={() => setOpen({ kind: 'create' })}>
              <RiAddLine size={18} />
              Add category
            </Button>
          ) : null
        }
      />
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(c) => c.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search categories' }}
        empty={
          <EmptyState
            icon={<RiPriceTag3Line size={32} />}
            title={needle ? 'No categories match' : 'No categories yet'}
            message={needle ? 'Try another name.' : 'Add categories before adding products.'}
          />
        }
      />

      {open?.kind === 'create' || open?.kind === 'edit' ? (
        <CategoryDialog category={open.kind === 'edit' ? open.row : null} onClose={close} />
      ) : null}

      <ConfirmDialog
        open={toggling !== null}
        onOpenChange={(isOpen) => !isOpen && close()}
        title={
          toggling?.isActive
            ? `Deactivate ${toggling.name}?`
            : `Activate ${toggling?.name ?? 'this category'}?`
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
                toast.success('Category saved');
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(isOpen) => !isOpen && close()}
        title={`Delete ${deleting?.name ?? 'this category'}?`}
        description="No product uses it. This can’t be undone."
        confirmLabel="Delete category"
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          if (!deleting) return;
          remove.mutate(deleting.id, {
            onSuccess: () => {
              close();
              toast.success('Category deleted');
            },
            onError: (err) => showError(err),
          });
        }}
      />
    </>
  );
}
