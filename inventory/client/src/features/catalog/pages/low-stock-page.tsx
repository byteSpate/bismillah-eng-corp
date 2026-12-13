import { RiAddLine, RiCheckboxCircleLine } from '@remixicon/react';
import { Link } from 'react-router';
import type { ProductView } from '@shared/schemas/catalog';
import { toMilli } from '@shared/units';
import {
  Badge,
  DataTable,
  EmptyState,
  PageHeader,
  Select,
  buttonVariants,
  formatQty,
  linkClass,
  type Column,
  type SelectOption,
} from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useAuth } from '../../auth/auth-provider';
import { useCategories, useProducts } from '../queries';

const PAGE_SIZE = 25;

function qty(value: number, unit: string) {
  return (
    <span className="tabular-nums whitespace-nowrap">
      {formatQty(value)} <span className="text-muted-foreground">{unit}</span>
    </span>
  );
}

/**
 * Low stock (FR-A7-01, app-flow.md §3): active products at or below their minimum stock,
 * with how much is needed to reach the minimum. Reads the products list with `lowStock=true`.
 */
export function LowStockPage() {
  const { can } = useAuth();
  const canOpenProduct = can('products.write');
  const canBuy = can('purchases.write');
  const params = useListParams<'q' | 'category'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const categories = useCategories();
  const categoryId = categories.data?.find((c) => c.id === params.get('category'))?.id;
  const list = useProducts({
    page: params.page,
    limit: PAGE_SIZE,
    q,
    categoryId,
    lowStock: true,
    active: 'true',
  });
  const filtered = q !== '' || categoryId !== undefined;
  const categoryOptions: SelectOption<string>[] = [
    { value: 'ALL', label: 'All categories' },
    ...(categories.data ?? []).map((c) => ({ value: c.id, label: c.name })),
  ];

  const columns: Column<ProductView>[] = [
    {
      key: 'code',
      header: 'Code',
      className: 'whitespace-nowrap',
      cell: (p) => <span className="font-mono text-xs">{p.code}</span>,
    },
    {
      key: 'name',
      header: 'Product',
      cell: (p) => (
        <div className="flex flex-col">
          {canOpenProduct ? (
            <Link to={`/products/${p.id}`} className={linkClass}>
              {p.name}
            </Link>
          ) : (
            <span className="font-semibold">{p.name}</span>
          )}
          <span className="text-xs text-muted-foreground">{p.category.name}</span>
        </div>
      ),
    },
    {
      key: 'stock',
      header: 'In stock',
      align: 'right',
      cell: (p) => {
        const stock = toMilli(p.stockQty);
        return (
          <div className="flex items-center justify-end gap-2">
            {stock <= 0 ? <Badge tone="danger">Out of stock</Badge> : <Badge tone="warning">Low</Badge>}
            {qty(stock, p.unit.shortName)}
          </div>
        );
      },
    },
    {
      key: 'min',
      header: 'Minimum',
      align: 'right',
      cell: (p) => qty(toMilli(p.minStock), p.unit.shortName),
    },
    {
      key: 'short',
      header: 'Short by',
      align: 'right',
      cell: (p) => qty(Math.max(0, toMilli(p.minStock) - toMilli(p.stockQty)), p.unit.shortName),
    },
  ];

  return (
    <>
      <PageHeader
        title="Low stock"
        description="Active products at or below their minimum stock."
        actions={
          canBuy ? (
            <Link to="/purchases/new" className={buttonVariants()}>
              <RiAddLine size={18} />
              Record purchase
            </Link>
          ) : null
        }
      />
      <DataTable
        columns={columns}
        rows={list.data?.rows ?? []}
        rowKey={(p) => p.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search code or name' }}
        toolbar={
          <Select
            aria-label="Filter by category"
            className="w-48"
            value={categoryId ?? 'ALL'}
            options={categoryOptions}
            onValueChange={(value) => params.update({ category: value === 'ALL' ? undefined : value })}
          />
        }
        pagination={
          list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined
        }
        empty={
          <EmptyState
            icon={<RiCheckboxCircleLine size={32} />}
            title={filtered ? 'No low-stock products match' : 'Nothing is low on stock'}
            message={
              filtered
                ? 'Try another search or category.'
                : 'Products show here when stock falls to their minimum.'
            }
          />
        }
      />
    </>
  );
}
