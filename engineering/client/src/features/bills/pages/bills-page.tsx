import { RiAddLine, RiBillLine } from '@remixicon/react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { PAYMENT_STATUSES, type PaymentStatus } from '@shared/enums';
import type { BillListItem } from '@shared/schemas/bills';
import { toPaisa } from '@shared/units';
import { DataTable, EmptyState, Money, PageHeader, Select, StatusBadge, buttonVariants, linkClass, type Column, type SelectOption } from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useBills } from '../queries';

const PAGE_SIZE = 25;
const PAYMENT_LABELS: Record<PaymentStatus, string> = { DUE: 'Due', PARTIAL: 'Partly paid', PAID: 'Paid' };
const PAYMENT_OPTIONS: SelectOption<PaymentStatus | 'ALL'>[] = [{ value: 'ALL', label: 'Any payment' }, ...PAYMENT_STATUSES.map((s) => ({ value: s, label: PAYMENT_LABELS[s] }))];

const COLUMNS: Column<BillListItem>[] = [
  {
    key: 'no',
    header: 'Bill',
    className: 'whitespace-nowrap',
    cell: (b) => (
      <span className="flex flex-col">
        <Link to={`/purchasing/bills/${b.id}`} className={linkClass}>
          {b.billNo}
        </Link>
        {b.supplierBillNo ? <span className="text-xs text-muted-foreground">{`Their no. ${b.supplierBillNo}`}</span> : null}
      </span>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (b) => formatBizDate(b.date) },
  {
    key: 'supplier',
    header: 'Supplier',
    cell: (b) => (
      <span className="flex flex-col">
        <span>{b.supplier.name}</span>
        {b.vendorOrder ? <span className="text-xs text-muted-foreground">{b.vendorOrder.poNo}</span> : null}
      </span>
    ),
  },
  { key: 'total', header: 'Total', align: 'right', cell: (b) => <Money paisa={toPaisa(b.total)} /> },
  { key: 'due', header: 'Due', align: 'right', cell: (b) => <Money paisa={toPaisa(b.due)} /> },
  { key: 'status', header: 'Status', cell: (b) => <StatusBadge status={b.status === 'VOIDED' ? 'VOIDED' : b.paymentStatus} /> },
];

/** Supplier bills, newest first (FR-B2-02). Admin only. */
export function BillsPage() {
  const params = useListParams<'q' | 'payment'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const paymentStatus = PAYMENT_STATUSES.find((s) => s === params.get('payment'));
  const list = useBills({ page: params.page, limit: PAGE_SIZE, q, paymentStatus, ...(paymentStatus ? { status: 'ACTIVE' as const } : {}) });
  const filtered = q !== '' || paymentStatus !== undefined;
  const newBill = (
    <Link to="/purchasing/bills/new" className={buttonVariants()}>
      <RiAddLine size={18} />
      New bill
    </Link>
  );

  return (
    <>
      <PageHeader title="Bills" description="What we owe suppliers and subcontractors. Make one from a PO issued, or on its own." actions={newBill} />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(b) => b.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search our or their bill number' }}
        toolbar={
          <Select aria-label="Filter by payment" className="w-44" value={paymentStatus ?? 'ALL'} options={PAYMENT_OPTIONS} onValueChange={(v) => params.update({ payment: v === 'ALL' ? undefined : v })} />
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiBillLine size={32} />}
            title={filtered ? 'No bills match' : 'No bills yet'}
            message={filtered ? 'Try another number or filter.' : 'Record a supplier’s bill when it arrives.'}
            action={filtered ? undefined : newBill}
          />
        }
      />
    </>
  );
}
