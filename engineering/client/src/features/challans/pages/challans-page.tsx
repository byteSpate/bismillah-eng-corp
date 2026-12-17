import { RiTruckLine } from '@remixicon/react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { DOC_STATUSES, type DocStatus } from '@shared/enums';
import type { ChallanListItem } from '@shared/schemas/challans';
import { DataTable, EmptyState, PageHeader, Select, StatusBadge, buttonVariants, linkClass, type Column, type SelectOption } from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useChallans } from '../queries';

const PAGE_SIZE = 25;
const STATUS_OPTIONS: SelectOption<DocStatus | 'ALL'>[] = [
  { value: 'ALL', label: 'Active and voided' },
  ...DOC_STATUSES.map((s) => ({ value: s, label: s === 'ACTIVE' ? 'Active' : 'Voided' })),
];

const COLUMNS: Column<ChallanListItem>[] = [
  {
    key: 'no',
    header: 'Challan',
    className: 'whitespace-nowrap',
    cell: (c) => (
      <Link to={`/jobs/challans/${c.id}`} className={linkClass}>
        {c.challanNo}
      </Link>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (c) => formatBizDate(c.date) },
  {
    key: 'order',
    header: 'Order',
    cell: (c) => (
      <span className="flex flex-col">
        <Link to={`/jobs/orders/${c.order.id}`} className={linkClass}>
          {c.order.orderNo}
        </Link>
        <span className="text-xs text-muted-foreground">{c.order.title}</span>
      </span>
    ),
  },
  { key: 'customer', header: 'Customer', cell: (c) => c.customer.name },
  { key: 'lines', header: 'Lines', align: 'right', cell: (c) => <span className="tabular-nums">{c.lineCount}</span> },
  { key: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.status === 'ACTIVE' && c.invoiced ? 'INVOICED' : c.status} /> },
];

/** Challans, newest first (FR-B1-04). A challan is made from an order. Admin only. */
export function ChallansPage() {
  const params = useListParams<'q' | 'status'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const status = DOC_STATUSES.find((s) => s === params.get('status'));
  const list = useChallans({ page: params.page, limit: PAGE_SIZE, q, status });
  const filtered = q !== '' || status !== undefined;
  const toOrders = (
    <Link to="/jobs/orders" className={buttonVariants({ variant: 'outline' })}>
      Go to orders
    </Link>
  );

  return (
    <>
      <PageHeader title="Challans" description="Goods delivered to customers. Make a challan from an order's page." />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(c) => c.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search challan number' }}
        toolbar={
          <Select aria-label="Filter by status" className="w-48" value={status ?? 'ALL'} options={STATUS_OPTIONS} onValueChange={(v) => params.update({ status: v === 'ALL' ? undefined : v })} />
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiTruckLine size={32} />}
            title={filtered ? 'No challans match' : 'No challans yet'}
            message={filtered ? 'Try another number or filter.' : 'Open an order and choose Make challan to deliver its goods.'}
            action={filtered ? undefined : toOrders}
          />
        }
      />
    </>
  );
}
