import { RiArrowGoBackLine, RiDownload2Line, RiForbidLine, RiHandCoinLine, RiRefund2Line } from '@remixicon/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatBizDate, todayBizDate } from '@shared/dates';
import { EXCHANGE_SETTLEMENTS, EXCHANGE_SETTLEMENT_LABELS, RETURN_CONDITION_LABELS, type ExchangeSettlement } from '@shared/enums';
import type { ExchangeListItem, ExchangeView } from '@shared/schemas/exchanges';
import { CUSTOMER_METHOD_LABELS } from '@shared/schemas/payments';
import { toPaisa } from '@shared/units';
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Facts,
  Money,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  buttonVariants,
  linkClass,
  toast,
  type Column,
  type SelectOption,
} from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useAuth } from '../../auth/auth-provider';
import { DateRangeFilter } from '../../ledger/components/date-range-filter';
import { useDateRange } from '../../ledger/use-date-range';
import { exchangesApi } from '../api';
import { useExchange, useExchanges, useVoidExchange } from '../queries';

const PAGE_SIZE = 25;
const ANY = 'ALL';
const SETTLEMENT_OPTIONS: SelectOption<ExchangeSettlement | typeof ANY>[] = [
  { value: ANY, label: 'Any settlement' },
  ...EXCHANGE_SETTLEMENTS.map((s) => ({ value: s, label: EXCHANGE_SETTLEMENT_LABELS[s] })),
];
const money = (d: string) => <Money paisa={toPaisa(d)} />;

/** "Pays ৳ 50.00" when the customer paid the difference, "Owed ৳ 46.00" when it was owed to them. */
function Difference({ value }: { value: string }) {
  const paisa = toPaisa(value);
  if (paisa === 0) return <span className="text-muted-foreground">Even</span>;
  return (
    <span className={paisa < 0 ? 'text-warning' : undefined}>
      {paisa < 0 ? 'Owed ' : 'Pays '}
      <Money paisa={Math.abs(paisa)} />
    </span>
  );
}

const COLUMNS: Column<ExchangeListItem>[] = [
  {
    key: 'no',
    header: 'Exchange',
    className: 'whitespace-nowrap',
    cell: (x) => (
      <Link to={`/sales/exchanges/${x.id}`} className={linkClass}>
        {x.exchangeNo}
      </Link>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (x) => formatBizDate(x.date) },
  { key: 'sale', header: 'Sale', className: 'whitespace-nowrap', cell: (x) => x.sale.saleNo },
  { key: 'customer', header: 'Customer', cell: (x) => x.customer?.name ?? 'Walk-in' },
  { key: 'back', header: 'Came back', align: 'right', cell: (x) => money(x.returnTotal) },
  { key: 'given', header: 'Given', align: 'right', cell: (x) => money(x.issueTotal) },
  { key: 'difference', header: 'Difference', align: 'right', cell: (x) => <Difference value={x.difference} /> },
  { key: 'settlement', header: 'Settled as', cell: (x) => EXCHANGE_SETTLEMENT_LABELS[x.settlement] },
  {
    key: 'status',
    header: 'Status',
    cell: (x) => (x.status === 'VOIDED' ? <StatusBadge status="VOIDED" /> : x.due === '0.00' ? null : <StatusBadge status="DUE" />),
  },
];

/** Exchanges, newest first (FR-A5-01). Showroom staff see today's only (the server limits it too). */
export function ExchangesPage() {
  const { can, user } = useAuth();
  const staff = user?.role === 'SHOWROOM_STAFF';
  const params = useListParams<'q' | 'settlement'>();
  const range = useDateRange();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const settlement = EXCHANGE_SETTLEMENTS.find((s) => s === params.get('settlement'));
  const today = staff ? todayBizDate() : null;
  const list = useExchanges({
    page: params.page,
    limit: PAGE_SIZE,
    q,
    saleId: undefined,
    settlement,
    status: undefined,
    from: today ?? range.range.from,
    to: today ?? range.range.to,
  });
  const filtered = q !== '' || settlement !== undefined || (!today && (range.raw.from !== '' || range.raw.to !== ''));

  return (
    <>
      <PageHeader
        title="Exchanges"
        description={staff ? "Today's returns and exchanges." : 'Goods taken back from earlier sales, and what was given in their place.'}
        actions={
          <>
            {can('refunds.request') ? (
              <Link to="/sales/refunds" className={buttonVariants({ variant: 'outline' })}>
                <RiRefund2Line size={18} />
                Refunds
              </Link>
            ) : null}
            <Link to="/sales/exchanges/new" className={buttonVariants()}>
              <RiArrowGoBackLine size={18} />
              New exchange
            </Link>
          </>
        }
      />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(x) => x.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search exchange, sale number or phone' }}
        toolbar={
          <>
            <Select
              aria-label="Filter by settlement"
              className="w-44"
              value={settlement ?? ANY}
              options={SETTLEMENT_OPTIONS}
              onValueChange={(v) => params.update({ settlement: v === ANY ? undefined : v })}
            />
            {today ? null : <DateRangeFilter from={range.raw.from} to={range.raw.to} error={range.error} onChange={range.set} />}
          </>
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiArrowGoBackLine size={32} />}
            title={filtered ? 'No exchanges match' : today ? 'No exchanges yet today' : 'No exchanges yet'}
            message={filtered ? 'Try another search or filter.' : undefined}
          />
        }
      />
    </>
  );
}

type ReturnLine = ExchangeView['returnLines'][number];
type IssueLine = ExchangeView['issueLines'][number];

const productCell = (l: { product: { name: string; code: string } }) => (
  <span className="flex flex-col">
    <span className="font-semibold">{l.product.name}</span>
    <span className="font-mono text-xs text-muted-foreground">{l.product.code}</span>
  </span>
);
const RETURN_COLUMNS: Column<ReturnLine>[] = [
  { key: 'product', header: 'Product', cell: productCell },
  { key: 'qty', header: 'Quantity', align: 'right', className: 'tabular-nums', cell: (l) => `${l.qty} ${l.product.unit.shortName}` },
  {
    key: 'condition',
    header: 'Condition',
    cell: (l) =>
      l.damage ? (
        <span className="flex items-center gap-2">
          <Badge tone="danger">{RETURN_CONDITION_LABELS[l.condition]}</Badge>
          <span className="text-xs text-muted-foreground">{l.damage.damageNo}</span>
        </span>
      ) : (
        <Badge tone="success">{RETURN_CONDITION_LABELS[l.condition]}</Badge>
      ),
  },
  { key: 'amount', header: 'Value', align: 'right', cell: (l) => money(l.amount) },
];
const ISSUE_COLUMNS: Column<IssueLine>[] = [
  { key: 'product', header: 'Product', cell: productCell },
  { key: 'qty', header: 'Quantity', align: 'right', className: 'tabular-nums', cell: (l) => `${l.qty} ${l.product.unit.shortName}` },
  { key: 'price', header: 'Price', align: 'right', cell: (l) => money(l.unitPrice) },
  { key: 'amount', header: 'Amount', align: 'right', cell: (l) => money(l.amount) },
];

/** One exchange (FR-A5-01…05): what came back, what was given, the settlement; slip PDF; void (Admin). */
export function ExchangePage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const exchange = useExchange(id);
  const voidRun = useVoidExchange();
  const [voiding, setVoiding] = useState(false);
  const x = exchange.data;
  if (!x) return <Skeleton className="h-64 w-full" />;

  const active = x.status === 'ACTIVE';
  const walkIn = [x.walkIn.name, x.walkIn.phone].filter((v) => v).join(', ');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={x.exchangeNo}
        meta={active ? <Badge tone="info">{EXCHANGE_SETTLEMENT_LABELS[x.settlement]}</Badge> : <StatusBadge status="VOIDED" />}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                exchangesApi.pdf(x.id, x.exchangeNo).catch((err: unknown) => showError(err));
              }}
            >
              <RiDownload2Line size={18} />
              Exchange slip
            </Button>
            {active && x.customer && x.due !== '0.00' && can('payments.in') ? (
              <Link to={`/customers/receipts/new?customerId=${x.customer.id}`} className={buttonVariants()}>
                <RiHandCoinLine size={18} />
                Receive payment
              </Link>
            ) : null}
            {active && can('records.void') ? (
              <Button variant="outline" onClick={() => setVoiding(true)}>
                <RiForbidLine size={18} />
                Void
              </Button>
            ) : null}
          </>
        }
      />
      {x.void ? (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          Voided by {x.void.by} on {formatDateTime(x.void.at)}: {x.void.reason}
        </p>
      ) : null}
      <Facts
        items={[
          {
            label: 'Sale',
            value: (
              <Link to={`/sales/${x.sale.id}`} className={linkClass}>
                {x.sale.saleNo}
              </Link>
            ),
          },
          {
            label: 'Customer',
            value: x.customer ? (
              <Link to={`/customers/${x.customer.id}`} className={linkClass}>
                {x.customer.name}
              </Link>
            ) : (
              `Walk-in${walkIn ? `: ${walkIn}` : ''}`
            ),
          },
          { label: 'Date', value: formatBizDate(x.date) },
          { label: 'By', value: x.createdBy ?? '—' },
          { label: 'Came back', value: money(x.returnTotal) },
          { label: 'Given', value: money(x.issueTotal) },
          { label: 'Difference', value: <Difference value={x.difference} /> },
          ...(toPaisa(x.difference) > 0
            ? [
                { label: 'Paid', value: money(x.paidAmount) },
                { label: 'Due', value: money(x.due) },
              ]
            : []),
          {
            label: 'Refund',
            value: x.refund ? (
              <Link to={`/sales/refunds/${x.refund.id}`} className={linkClass}>
                {x.refund.refundNo}
              </Link>
            ) : (
              '—'
            ),
          },
          { label: 'Reason', value: x.reason ?? '—' },
        ]}
      />

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Came back</h2>
        <DataTable columns={RETURN_COLUMNS} rows={x.returnLines} rowKey={(l) => l.saleItemId} empty={null} />
      </section>
      {x.issueLines.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Given in exchange</h2>
          <DataTable columns={ISSUE_COLUMNS} rows={x.issueLines} rowKey={(l) => l.product.id} empty={null} />
          <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="text-right">{money(x.issueSubtotal)}</dd>
            <dt className="text-muted-foreground">VAT {x.vatRate}%</dt>
            <dd className="text-right">{money(x.issueVat)}</dd>
            <dt className="font-semibold">Total</dt>
            <dd className="text-right font-semibold">{money(x.issueTotal)}</dd>
          </dl>
        </section>
      ) : null}

      {x.payments.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Money receipts</h2>
          <DataTable
            columns={[
              {
                key: 'no',
                header: 'Receipt',
                className: 'whitespace-nowrap',
                cell: (p) =>
                  x.customer ? (
                    <Link to={`/customers/receipts/${p.id}`} className={linkClass}>
                      {p.paymentNo}
                    </Link>
                  ) : (
                    p.paymentNo
                  ),
              },
              { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (p) => formatBizDate(p.date) },
              { key: 'method', header: 'Method', cell: (p) => CUSTOMER_METHOD_LABELS[p.method] },
              { key: 'reference', header: 'Reference', cell: (p) => p.reference ?? '—' },
              { key: 'amount', header: 'Amount', align: 'right', cell: (p) => money(p.amount) },
              { key: 'status', header: 'Status', cell: (p) => <StatusBadge status={p.status} /> },
            ]}
            rows={x.payments}
            rowKey={(p) => p.id}
            empty={null}
          />
        </section>
      ) : null}

      <ConfirmDialog
        open={voiding}
        onOpenChange={setVoiding}
        title={`Void ${x.exchangeNo}?`}
        description="What came back leaves stock again, what was given comes back into stock, its receipts are voided and the difference comes off the customer's account. This can't be undone."
        confirmLabel="Void exchange"
        destructive
        requireReason
        pending={voidRun.isPending}
        onConfirm={(reason) => {
          voidRun.mutate(
            { id: x.id, reason },
            {
              onSuccess: () => {
                setVoiding(false);
                toast.success(`${x.exchangeNo} voided`);
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />
    </div>
  );
}
