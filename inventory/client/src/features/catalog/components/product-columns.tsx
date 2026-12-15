import { RiMore2Line } from '@remixicon/react';
import { Link } from 'react-router';
import type { ProductView } from '@shared/schemas/catalog';
import { toMilli, toPaisa } from '@shared/units';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Money,
  StatusBadge,
  formatQty,
  linkClass,
  type Column,
} from '@ui';

export type ProductAction = 'edit' | 'toggle';

/** Product table columns. Cost and actions only for roles that manage products. */
export function productColumns(opts: {
  canWrite: boolean;
  onAction: (action: ProductAction, product: ProductView) => void;
}): Column<ProductView>[] {
  const money = (value: string | null) => (value === null ? null : <Money paisa={toPaisa(value)} />);
  return [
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
          {opts.canWrite ? (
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
    { key: 'shop', header: 'Shop price', align: 'right', cell: (p) => money(p.shopPrice) },
    { key: 'wholesale', header: 'Wholesale', align: 'right', cell: (p) => money(p.wholesalePrice) },
    ...(opts.canWrite
      ? [
          {
            key: 'buy',
            header: 'Buy price',
            align: 'right' as const,
            cell: (p: ProductView) => money(p.buyPrice),
          },
        ]
      : []),
    {
      key: 'stock',
      header: 'Stock',
      align: 'right',
      cell: (p) => (
        <div className="flex items-center justify-end gap-2 whitespace-nowrap">
          {p.lowStock ? <Badge tone="warning">Low</Badge> : null}
          <span className="tabular-nums">
            {formatQty(toMilli(p.stockQty))} <span className="text-muted-foreground">{p.unit.shortName}</span>
          </span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (p) => <StatusBadge status={p.isActive ? 'ACTIVE' : 'INACTIVE'} />,
    },
    ...(opts.canWrite
      ? [
          {
            key: 'actions',
            header: '',
            className: 'w-12',
            cell: (p: ProductView) => (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="ghost" size="icon" aria-label={`Actions for ${p.code}`}>
                      <RiMore2Line size={16} />
                    </Button>
                  }
                />
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={() => opts.onAction('edit', p)}>Edit</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => opts.onAction('toggle', p)}>
                    {p.isActive ? 'Deactivate' : 'Activate'}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ),
          },
        ]
      : []),
  ];
}
