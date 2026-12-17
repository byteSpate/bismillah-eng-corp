import { RiAddLine, RiHandCoinLine } from '@remixicon/react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { PAYMENT_METHODS, type PaymentDirection, type PaymentMethod } from '@shared/enums';
import { CUSTOMER_METHOD_LABELS, SUPPLIER_METHOD_LABELS, type PaymentListItem } from '@shared/schemas/payments';
import { toPaisa } from '@shared/units';
import { DataTable, EmptyState, Money, PageHeader, Select, StatusBadge, buttonVariants, linkClass, type Column, type SelectOption } from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { usePayments } from '../queries';

const PAGE_SIZE = 25;
const ANY = 'ALL';
const DIRECTION_OPTIONS: SelectOption<PaymentDirection>[] = [
  { value: 'IN', label: 'Money in (receipts)' },
  { value: 'OUT', label: 'Money out (payments)' },
];

function columnsFor(direction: PaymentDirection): Column<PaymentListItem>[] {
  const out = direction === 'OUT';
  const labels = out ? SUPPLIER_METHOD_LABELS : CUSTOMER_METHOD_LABELS;
  return [
    {
      key: 'no',
      header: out ? 'Voucher' : 'Receipt',
      className: 'whitespace-nowrap',
      cell: (p) => (
        <div className="flex flex-col">
          <Link to={`/payments/${p.id}`} className={linkClass}>
            {p.paymentNo}
          </Link>
          {p.reference ? <span className="text-xs text-muted-foreground">Ref {p.reference}</span> : null}
        </div>
      ),
    },
    { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (p) => formatBizDate(p.date) },
    { key: 'party', header: out ? 'Supplier' : 'Customer', cell: (p) => p.party.name },
    { key: 'method', header: 'Method', cell: (p) => labels[p.method] },
    { key: 'amount', header: 'Amount', align: 'right', cell: (p) => <Money paisa={toPaisa(p.amount)} /> },
    {
      key: 'ahead',
      header: out ? 'Left as advance' : 'Left as credit',
      align: 'right',
      cell: (p) => (p.unallocated === '0.00' ? '—' : <Money paisa={toPaisa(p.unallocated)} />),
    },
    { key: 'status', header: 'Status', cell: (p) => <StatusBadge status={p.status} /> },
  ];
}

/** Engineering payments, newest first (FR-B7-02): money receipts in, payment vouchers out. Admin only. */
export function PaymentsPage() {
  const params = useListParams<'q' | 'method' | 'direction'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const direction: PaymentDirection = params.get('direction') === 'OUT' ? 'OUT' : 'IN';
  const method = PAYMENT_METHODS.find((m) => m === params.get('method'));
  const list = usePayments({ direction, page: params.page, limit: PAGE_SIZE, q, method, status: undefined });
  const filtered = q !== '' || method !== undefined;
  const labels = direction === 'OUT' ? SUPPLIER_METHOD_LABELS : CUSTOMER_METHOD_LABELS;
  const methodOptions: SelectOption<PaymentMethod | typeof ANY>[] = [{ value: ANY, label: 'Any method' }, ...PAYMENT_METHODS.map((m) => ({ value: m, label: labels[m] }))];

  return (
    <>
      <PageHeader
        title="Payments"
        description="Money in from customers against invoices, and money out to suppliers against bills."
        actions={
          <>
            <Link to="/payments/pay" className={buttonVariants({ variant: 'outline' })}>
              <RiAddLine size={18} />
              Pay supplier
            </Link>
            <Link to="/payments/receive" className={buttonVariants()}>
              <RiAddLine size={18} />
              Receive money
            </Link>
          </>
        }
      />
      <DataTable
        columns={columnsFor(direction)}
        rows={list.data?.rows ?? []}
        rowKey={(p) => p.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search number or reference' }}
        toolbar={
          <>
            <Select aria-label="Money in or out" className="w-52" value={direction} options={DIRECTION_OPTIONS} onValueChange={(v) => params.update({ direction: v === 'IN' ? undefined : v })} />
            <Select aria-label="Filter by method" className="w-44" value={method ?? ANY} options={methodOptions} onValueChange={(v) => params.update({ method: v === ANY ? undefined : v })} />
          </>
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiHandCoinLine size={32} />}
            title={filtered ? 'No payments match' : direction === 'OUT' ? 'No supplier payments yet' : 'No money received yet'}
            message={filtered ? 'Try another search or filter.' : direction === 'OUT' ? 'Pay a supplier when a bill is settled.' : 'Receive money when a customer pays an invoice.'}
          />
        }
      />
    </>
  );
}
