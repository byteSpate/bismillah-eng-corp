import { RiAddLine, RiArchiveLine, RiDownload2Line, RiUpload2Line } from '@remixicon/react';
import { useState } from 'react';
import type { ProductView } from '@shared/schemas/catalog';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Label,
  PageHeader,
  Select,
  toast,
  type SelectOption,
} from '@ui';
import { showError } from '../../../lib/errors';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useAuth } from '../../auth/auth-provider';
import { catalogApi } from '../api';
import { CatalogTabs } from '../components/catalog-tabs';
import { ProductImportDialog } from '../components/import-dialog';
import { productColumns, type ProductAction } from '../components/product-columns';
import { ProductFormDialog } from '../components/product-form-dialog';
import { useCategories, useProducts, useSaveProduct } from '../queries';

const PAGE_SIZE = 25;
type StatusFilter = 'ALL' | 'true' | 'false';
const STATUS_OPTIONS: SelectOption<StatusFilter>[] = [
  { value: 'ALL', label: 'Any status' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];
type Open = { kind: ProductAction; product: ProductView } | { kind: 'create' } | { kind: 'import' } | null;

export function ProductsPage() {
  const { can } = useAuth();
  const canWrite = can('products.write');
  const params = useListParams<'q' | 'category' | 'active' | 'low'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const categories = useCategories();
  const categoryId = categories.data?.find((c) => c.id === params.get('category'))?.id;
  const active = STATUS_OPTIONS.find((o) => o.value !== 'ALL' && o.value === params.get('active'))?.value;
  const lowStock = params.get('low') === 'true';
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);

  const list = useProducts({
    page: params.page,
    limit: PAGE_SIZE,
    q,
    categoryId,
    lowStock,
    active: active === 'true' || active === 'false' ? active : undefined,
  });
  const save = useSaveProduct();
  const toggling = open?.kind === 'toggle' ? open.product : null;
  const filtered = q !== '' || categoryId !== undefined || active !== undefined || lowStock;
  const categoryOptions: SelectOption<string>[] = [
    { value: 'ALL', label: 'All categories' },
    ...(categories.data ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];

  return (
    <>
      <CatalogTabs />
      <PageHeader
        title="Products"
        description="Codes, prices and stock levels. Stock changes only through stock documents."
        actions={
          canWrite ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  catalogApi.exportProducts().catch((err: unknown) => showError(err));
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
                Add product
              </Button>
            </>
          ) : null
        }
      />
      <DataTable
        columns={productColumns({ canWrite, onAction: (kind, product) => setOpen({ kind, product }) })}
        rows={list.data?.rows ?? []}
        rowKey={(p) => p.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search code or name' }}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter by category"
              className="w-48"
              value={categoryId ?? 'ALL'}
              options={categoryOptions}
              onValueChange={(value) => params.update({ category: value === 'ALL' ? undefined : value })}
            />
            <Select
              aria-label="Filter by status"
              className="w-36"
              value={active ?? 'ALL'}
              options={STATUS_OPTIONS}
              onValueChange={(value) => params.update({ active: value === 'ALL' ? undefined : value })}
            />
            <div className="flex items-center gap-2 px-1">
              <Checkbox
                id="low-stock"
                checked={lowStock}
                onCheckedChange={(checked) => params.update({ low: checked ? 'true' : undefined })}
              />
              <Label htmlFor="low-stock">Low stock only</Label>
            </div>
          </div>
        }
        pagination={
          list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined
        }
        empty={
          <EmptyState
            icon={<RiArchiveLine size={32} />}
            title={filtered ? 'No products match' : 'No products yet'}
            message={
              filtered
                ? 'Try another search or filter.'
                : canWrite
                  ? 'Add products one by one or import them from Excel.'
                  : undefined
            }
          />
        }
      />

      {open?.kind === 'create' || open?.kind === 'edit' ? (
        <ProductFormDialog product={open.kind === 'edit' ? open.product : null} onClose={close} />
      ) : null}
      {open?.kind === 'import' ? <ProductImportDialog onClose={close} /> : null}

      <ConfirmDialog
        open={toggling !== null}
        onOpenChange={(isOpen) => !isOpen && close()}
        title={
          toggling?.isActive
            ? `Deactivate ${toggling.code}?`
            : `Activate ${toggling?.code ?? 'this product'}?`
        }
        description={
          toggling?.isActive
            ? 'It no longer shows in POS and purchase search. Its stock and history stay.'
            : 'It shows in POS and purchase search again.'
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
                toast.success('Product saved');
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />
    </>
  );
}
