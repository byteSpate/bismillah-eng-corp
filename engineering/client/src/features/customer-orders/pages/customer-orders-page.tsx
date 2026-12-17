import { RiAddLine, RiBriefcaseLine } from '@remixicon/react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { ORDER_KINDS, ORDER_KIND_LABELS, ORDER_STATES, ORDER_STATE_LABELS, type OrderKind, type OrderState } from '@shared/enums';
import type { CustomerOrderListItem } from '@shared/schemas/customer-orders';
import { toPaisa } from '@shared/units';
import { DataTable, EmptyState, Money, PageHeader, Select, StatusBadge, buttonVariants, linkClass, type Column, type SelectOption } from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useCustomerOrders } from '../queries';

const PAGE_SIZE = 25;
const STATE_OPTIONS: SelectOption<OrderState | 'ALL'>[] = [{ value: 'ALL', label: 'Any status' }, ...ORDER_STATES.map((s) => ({ value: s, label: ORDER_STATE_LABELS[s] }))];
const KIND_OPTIONS: SelectOption<OrderKind | 'ALL'>[] = [{ value: 'ALL', label: 'POs and direct jobs' }, ...ORDER_KINDS.map((k) => ({ value: k, label: ORDER_KIND_LABELS[k] }))];

const COLUMNS: Column<CustomerOrderListItem>[] = [
  {
    key: 'no',
    header: 'Order',
    className: 'whitespace-nowrap',
    cell: (o) => (
      <span className="flex flex-col">
        <Link to={`/jobs/orders/${o.id}`} className={linkClass}>
          {o.orderNo}
        </Link>
        <span className="text-xs text-muted-foreground">{o.customerPoNo ? `PO ${o.customerPoNo}` : 'Direct job'}</span>
      </span>
    ),
  },
  {
    key: 'job',
    header: 'Job',
    cell: (o) => (
      <span className="flex flex-col">
        <span className="font-semibold">{o.title}</span>
        <span className="text-xs text-muted-foreground">{o.customer.name}</span>
      </span>
    ),
  },
  { key: 'delivery', header: 'Delivery by', className: 'whitespace-nowrap tabular-nums', cell: (o) => (o.deliveryDate ? formatBizDate(o.deliveryDate) : '—') },
  { key: 'total', header: 'Total', align: 'right', cell: (o) => <Money paisa={toPaisa(o.subtotal)} /> },
  { key: 'state', header: 'Status', cell: (o) => <StatusBadge status={o.status === 'VOIDED' ? 'VOIDED' : o.state} /> },
];

/** PO received and direct jobs, newest first (FR-B1-01, FR-B1-02). Admin only. */
export function CustomerOrdersPage() {
  const params = useListParams<'q' | 'state' | 'kind'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const state = ORDER_STATES.find((s) => s === params.get('state'));
  const kind = ORDER_KINDS.find((k) => k === params.get('kind'));
  const list = useCustomerOrders({ page: params.page, limit: PAGE_SIZE, q, state, kind });
  const filtered = q !== '' || state !== undefined || kind !== undefined;
  const newOrder = (
    <Link to="/jobs/orders/new" className={buttonVariants()}>
      <RiAddLine size={18} />
      New order
    </Link>
  );

  return (
    <>
      <PageHeader title="PO received" description="Customer POs and direct jobs. Challans and invoices are made from an order." actions={newOrder} />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(o) => o.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search order or PO number, or title' }}
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Filter by kind" className="w-52" value={kind ?? 'ALL'} options={KIND_OPTIONS} onValueChange={(v) => params.update({ kind: v === 'ALL' ? undefined : v })} />
            <Select aria-label="Filter by status" className="w-44" value={state ?? 'ALL'} options={STATE_OPTIONS} onValueChange={(v) => params.update({ state: v === 'ALL' ? undefined : v })} />
          </div>
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiBriefcaseLine size={32} />}
            title={filtered ? 'No orders match' : 'No orders yet'}
            message={filtered ? 'Try another search or filter.' : 'Record a customer PO when it arrives, or a direct job.'}
            action={filtered ? undefined : newOrder}
          />
        }
      />
    </>
  );
}
