import { RiMore2Line } from '@remixicon/react';
import { Link } from 'react-router';
import { CUSTOMER_TYPE_LABELS } from '@shared/enums';
import type { CustomerView } from '@shared/schemas/parties';
import { toPaisa } from '@shared/units';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Money,
  StatusBadge,
  linkClass,
  type Column,
} from '@ui';

export type CustomerAction = 'edit' | 'toggle';

/** Customer table columns. The row menu only for roles that manage customers. */
export function customerColumns(opts: {
  canManage: boolean;
  onAction: (action: CustomerAction, customer: CustomerView) => void;
}): Column<CustomerView>[] {
  return [
    {
      key: 'code',
      header: 'Code',
      className: 'whitespace-nowrap',
      cell: (c) => <span className="font-mono text-xs">{c.code}</span>,
    },
    {
      key: 'name',
      header: 'Customer',
      cell: (c) => (
        <div className="flex flex-col">
          <Link to={`/customers/${c.id}`} className={linkClass}>
            {c.name}
          </Link>
          {c.address ? <span className="text-xs text-muted-foreground">{c.address}</span> : null}
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      cell: (c) => <Badge tone={c.type === 'DISTRIBUTOR' ? 'info' : 'neutral'}>{CUSTOMER_TYPE_LABELS[c.type]}</Badge>,
    },
    { key: 'phone', header: 'Phone', className: 'whitespace-nowrap tabular-nums', cell: (c) => c.phone ?? '—' },
    {
      key: 'limit',
      header: 'Credit limit',
      align: 'right',
      cell: (c) => (c.creditLimit === null ? '—' : <Money paisa={toPaisa(c.creditLimit)} />),
    },
    { key: 'balance', header: 'Due', align: 'right', cell: (c) => <Money paisa={toPaisa(c.balance)} /> },
    { key: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
    ...(opts.canManage
      ? [
          {
            key: 'actions',
            header: '',
            className: 'w-12',
            cell: (c: CustomerView) => (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="ghost" size="icon" aria-label={`Actions for ${c.name}`}>
                      <RiMore2Line size={16} />
                    </Button>
                  }
                />
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={() => opts.onAction('edit', c)}>Edit</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => opts.onAction('toggle', c)}>
                    {c.isActive ? 'Deactivate' : 'Activate'}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ),
          },
        ]
      : []),
  ];
}
