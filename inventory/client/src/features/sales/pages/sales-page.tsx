import { RiExchangeLine, RiReceiptLine, RiRefund2Line, RiShoppingCartLine } from '@remixicon/react';
import { Link } from 'react-router';
import { formatBizDate, todayBizDate } from '@shared/dates';
import { PAYMENT_STATUSES, type PaymentStatus } from '@shared/enums';
import type { SaleListItem } from '@shared/schemas/sales';
import { toPaisa } from '@shared/units';
import { DataTable, EmptyState, Facts, Money, PageHeader, Select, StatusBadge, buttonVariants, linkClass, statusOf, type Column, type SelectOption } from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useAuth } from '../../auth/auth-provider';
import { DateRangeFilter } from '../../ledger/components/date-range-filter';
import { useDateRange } from '../../ledger/use-date-range';
import { useSales, useTodaySummary } from '../queries';

const PAGE_SIZE = 25;
const ANY = 'ALL';
const PAYMENT_OPTIONS: SelectOption<PaymentStatus | typeof ANY>[] = [
  { value: ANY, label: 'Any payment' },
  ...PAYMENT_STATUSES.map((s) => ({ value: s, label: statusOf(s).label })),
];
const money = (d: string) => <Money paisa={toPaisa(d)} />;

const buyer = (s: SaleListItem): string => s.customer?.name ?? (s.walkIn.name ? `${s.walkIn.name} (walk-in)` : 'Walk-in');

const COLUMNS: Column<SaleListItem>[] = [
  {
    key: 'no',
    header: 'Sale',
    className: 'whitespace-nowrap',
    cell: (s) => (
      <Link to={`/sales/${s.id}`} className={linkClass}>
        {s.saleNo}
      </Link>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (s) => formatBizDate(s.date) },
  {
    key: 'customer',
    header: 'Customer',
    cell: (s) => {
      const phone = s.customer?.phone ?? s.walkIn.phone;
      return (
        <span className="flex flex-col">
          <span>{buyer(s)}</span>
          {phone ? <span className="text-xs text-muted-foreground">{phone}</span> : null}
        </span>
      );
    },
  },
  { key: 'by', header: 'Sold by', cell: (s) => s.createdBy ?? '—' },
  { key: 'total', header: 'Total', align: 'right', cell: (s) => money(s.total) },
  { key: 'due', header: 'Due', align: 'right', cell: (s) => (s.status === 'VOIDED' ? '—' : money(s.due)) },
  { key: 'status', header: 'Status', cell: (s) => <StatusBadge status={s.status === 'VOIDED' ? 'VOIDED' : s.paymentStatus} /> },
];

/** The sales table with search and a payment filter. `today` fixes the date; otherwise a From/To filter shows. */
function SalesTable({ today }: { today: string | null }) {
  const { can } = useAuth();
  const params = useListParams<'q' | 'paymentStatus'>();
  const range = useDateRange();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const paymentStatus = PAYMENT_STATUSES.find((s) => s === params.get('paymentStatus'));
  const list = useSales({
    page: params.page,
    limit: PAGE_SIZE,
    q,
    paymentStatus,
    customerId: undefined,
    from: today ?? range.range.from,
    to: today ?? range.range.to,
  });
  const filtered = q !== '' || paymentStatus !== undefined || (!today && (range.raw.from !== '' || range.raw.to !== ''));

  return (
    <DataTable
      columns={COLUMNS}
      rows={list.data?.rows ?? []}
      rowKey={(s) => s.id}
      loading={list.isPending}
      search={{ value: search, onChange: setSearch, placeholder: 'Search sale number or phone' }}
      toolbar={
        <>
          <Select
            aria-label="Filter by payment"
            className="w-40"
            value={paymentStatus ?? ANY}
            options={PAYMENT_OPTIONS}
            onValueChange={(v) => params.update({ paymentStatus: v === ANY ? undefined : v })}
          />
          {today ? null : <DateRangeFilter from={range.raw.from} to={range.raw.to} error={range.error} onChange={range.set} />}
        </>
      }
      pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
      empty={
        <EmptyState
          icon={<RiReceiptLine size={32} />}
          title={filtered ? 'No sales match' : today ? 'No sales yet today' : 'No sales yet'}
          message={filtered ? 'Try another search or filter.' : undefined}
          action={
            !filtered && can('sales.create') ? (
              <Link to="/pos" className={buttonVariants()}>
                Open POS
              </Link>
            ) : undefined
          }
        />
      }
    />
  );
}

const posLink = (
  <Link to="/pos" className={buttonVariants()}>
    <RiShoppingCartLine size={18} />
    New sale
  </Link>
);

/** All sales, newest first (FR-A4-06). Showroom staff see today's only (the server limits it too). */
export function SalesPage() {
  const { can, user } = useAuth();
  const staff = user?.role === 'SHOWROOM_STAFF';
  return (
    <>
      <PageHeader
        title="Sales"
        description={staff ? "Today's sales from every counter." : 'Every sale, with what was paid and what is still due.'}
        actions={
          <>
            {can('exchanges.create') ? (
              <Link to="/sales/exchanges" className={buttonVariants({ variant: 'outline' })}>
                <RiExchangeLine size={18} />
                Exchanges
              </Link>
            ) : null}
            {can('refunds.request') ? (
              <Link to="/sales/refunds" className={buttonVariants({ variant: 'outline' })}>
                <RiRefund2Line size={18} />
                Refunds
              </Link>
            ) : null}
            {can('sales.create') ? posLink : null}
          </>
        }
      />
      <SalesTable today={staff ? todayBizDate() : null} />
    </>
  );
}

/** Today's sales and takings (the Showroom staff's sales page). */
export function TodaySalesPage() {
  const { can } = useAuth();
  const summary = useTodaySummary().data;
  const value = (pick: (s: NonNullable<typeof summary>) => string) => (summary ? money(pick(summary)) : '—');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Today's sales" description={summary ? formatBizDate(summary.date) : undefined} actions={can('sales.create') ? posLink : null} />
      <Facts
        items={[
          { label: 'Sales', value: summary ? summary.count : '—' },
          { label: 'Total', value: value((s) => s.total) },
          { label: 'Cash', value: value((s) => s.cash) },
          { label: 'Mobile banking', value: value((s) => s.mobile) },
          { label: 'Bank and cheque', value: value((s) => s.bank) },
          { label: 'Due', value: value((s) => s.due) },
        ]}
      />
      <SalesTable today={todayBizDate()} />
    </div>
  );
}
