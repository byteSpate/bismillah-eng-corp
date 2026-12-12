import { RiAddLine, RiWallet3Line } from '@remixicon/react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { PAYMENT_METHODS, type PaymentMethod } from '@shared/enums';
import { SUPPLIER_METHOD_LABELS, type PaymentListItem } from '@shared/schemas/payments';
import { toPaisa } from '@shared/units';
import { DataTable, EmptyState, Money, PageHeader, Select, StatusBadge, buttonVariants, linkClass, type Column, type SelectOption } from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { usePayments } from '../queries';

const PAGE_SIZE = 25;
const ANY = 'ALL';
const METHOD_OPTIONS: SelectOption<PaymentMethod | typeof ANY>[] = [
  { value: ANY, label: 'Any method' },
  ...PAYMENT_METHODS.map((m) => ({ value: m, label: SUPPLIER_METHOD_LABELS[m] })),
];

const COLUMNS: Column<PaymentListItem>[] = [
  {
    key: 'no',
    header: 'Voucher',
    className: 'whitespace-nowrap',
    cell: (p) => (
      <div className="flex flex-col">
        <Link to={`/purchases/payments/${p.id}`} className={linkClass}>
          {p.paymentNo}
        </Link>
        {p.reference ? <span className="text-xs text-muted-foreground">Ref {p.reference}</span> : null}
      </div>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (p) => formatBizDate(p.date) },
  { key: 'supplier', header: 'Supplier', cell: (p) => p.party?.name ?? '—' },
  { key: 'method', header: 'Method', cell: (p) => SUPPLIER_METHOD_LABELS[p.method] },
  { key: 'amount', header: 'Amount', align: 'right', cell: (p) => <Money paisa={toPaisa(p.amount)} /> },
  {
    key: 'advance',
    header: 'Left as advance',
    align: 'right',
    cell: (p) => (p.unallocated === '0.00' ? '—' : <Money paisa={toPaisa(p.unallocated)} />),
  },
  { key: 'status', header: 'Status', cell: (p) => <StatusBadge status={p.status} /> },
];

/** Supplier payments, newest first (FR-A3-04). Admin and Manager. */
export function PaymentsPage() {
  const params = useListParams<'q' | 'method'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const method = PAYMENT_METHODS.find((m) => m === params.get('method'));
  const list = usePayments({ page: params.page, limit: PAGE_SIZE, q, method, status: undefined });
  const filtered = q !== '' || method !== undefined;

  return (
    <>
      <PageHeader
        title="Supplier payments"
        description="Money paid to suppliers: against purchases, the opening payable, or ahead as an advance."
        actions={
          <Link to="/purchases/payments/new" className={buttonVariants()}>
            <RiAddLine size={18} />
            Record payment
          </Link>
        }
      />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(p) => p.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search voucher or reference' }}
        toolbar={
          <Select
            aria-label="Filter by method"
            className="w-44"
            value={method ?? ANY}
            options={METHOD_OPTIONS}
            onValueChange={(v) => params.update({ method: v === ANY ? undefined : v })}
          />
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiWallet3Line size={32} />}
            title={filtered ? 'No payments match' : 'No supplier payments yet'}
            message={filtered ? 'Try another search or filter.' : 'Record a payment when money goes to a supplier.'}
            action={
              filtered ? undefined : (
                <Link to="/purchases/payments/new" className={buttonVariants()}>
                  Record payment
                </Link>
              )
            }
          />
        }
      />
    </>
  );
}
