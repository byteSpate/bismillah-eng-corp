import { RiMore2Line } from '@remixicon/react';
import { Link } from 'react-router';
import { divRoundHalfUp } from '@shared/calc';
import type { ProductView } from '@shared/schemas/catalog';
import { COST_PER_PAISA, toCost, toMilli } from '@shared/units';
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

/** Cost (paisa × 100) per unit, shown to the paisa (half-up, as everywhere). */
const costPaisa = (cost: string) => divRoundHalfUp(BigInt(toCost(cost)), BigInt(COST_PER_PAISA));

/** Product table columns. Engineering has no sale prices: stock and average cost only. */
export function productColumns(opts: {
  canWrite: boolean;
  onAction: (action: ProductAction, product: ProductView) => void;
}): Column<ProductView>[] {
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
            <Link to={`/stock/products/${p.id}`} className={linkClass}>
              {p.name}
            </Link>
          ) : (
            <span className="font-semibold">{p.name}</span>
          )}
          <span className="text-xs text-muted-foreground">{p.category.name}</span>
        </div>
      ),
    },
    { key: 'avgCost', header: 'Avg cost', align: 'right', cell: (p) => <Money paisa={costPaisa(p.avgCost)} /> },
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
