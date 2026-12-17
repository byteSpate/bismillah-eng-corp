import { RiAddLine, RiShoppingBag3Line } from '@remixicon/react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { VENDOR_ORDER_STATES, VENDOR_ORDER_STATE_LABELS, type VendorOrderState } from '@shared/enums';
import type { VendorOrderListItem } from '@shared/schemas/vendor-orders';
import { toPaisa } from '@shared/units';
import { DataTable, EmptyState, Money, PageHeader, Select, StatusBadge, buttonVariants, linkClass, type Column, type SelectOption } from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useVendorOrders } from '../queries';

const PAGE_SIZE = 25;
const STATE_OPTIONS: SelectOption<VendorOrderState | 'ALL'>[] = [{ value: 'ALL', label: 'Any state' }, ...VENDOR_ORDER_STATES.map((s) => ({ value: s, label: VENDOR_ORDER_STATE_LABELS[s] }))];

const COLUMNS: Column<VendorOrderListItem>[] = [
  {
    key: 'no',
    header: 'PO',
    className: 'whitespace-nowrap',
    cell: (p) => (
      <Link to={`/purchasing/orders/${p.id}`} className={linkClass}>
        {p.poNo}
      </Link>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (p) => formatBizDate(p.date) },
  {
    key: 'supplier',
    header: 'Supplier',
    cell: (p) => (
      <span className="flex flex-col">
        <span>{p.supplier.name}</span>
        {p.order ? <span className="text-xs text-muted-foreground">{`For ${p.order.orderNo}, ${p.order.title}`}</span> : null}
      </span>
    ),
  },
  { key: 'total', header: 'Total', align: 'right', cell: (p) => <Money paisa={toPaisa(p.total)} /> },
  { key: 'state', header: 'State', cell: (p) => <StatusBadge status={p.state} /> },
];

/** POs issued to suppliers and subcontractors, newest first (FR-B2-01). Admin only. */
export function VendorOrdersPage() {
  const params = useListParams<'q' | 'state'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const state = VENDOR_ORDER_STATES.find((s) => s === params.get('state'));
  const list = useVendorOrders({ page: params.page, limit: PAGE_SIZE, q, state });
  const filtered = q !== '' || state !== undefined;
  const newPo = (
    <Link to="/purchasing/orders/new" className={buttonVariants()}>
      <RiAddLine size={18} />
      New PO
    </Link>
  );

  return (
    <>
      <PageHeader title="PO issued" description="What we ordered from suppliers and subcontractors. Save as a draft, then issue it to send." actions={newPo} />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(p) => p.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search PO number' }}
        toolbar={<Select aria-label="Filter by state" className="w-44" value={state ?? 'ALL'} options={STATE_OPTIONS} onValueChange={(v) => params.update({ state: v === 'ALL' ? undefined : v })} />}
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiShoppingBag3Line size={32} />}
            title={filtered ? 'No PO matches' : 'No PO issued yet'}
            message={filtered ? 'Try another number or state.' : 'Order materials or work from a supplier or subcontractor.'}
            action={filtered ? undefined : newPo}
          />
        }
      />
    </>
  );
}
