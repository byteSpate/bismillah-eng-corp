import { RiAddLine, RiInboxArchiveLine, RiShoppingBag3Line, RiWallet3Line } from '@remixicon/react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { PAYMENT_STATUSES, RECEIVE_STATUSES, type PaymentStatus, type ReceiveStatus } from '@shared/enums';
import type { PurchaseListItem } from '@shared/schemas/purchases';
import { toPaisa } from '@shared/units';
import { DataTable, EmptyState, Money, PageHeader, Select, StatusBadge, buttonVariants, linkClass, statusOf, type Column, type SelectOption } from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useAuth } from '../../auth/auth-provider';
import { usePurchases } from '../queries';

const PAGE_SIZE = 25;
const ANY = 'ALL';
const PAYMENT_OPTIONS: SelectOption<PaymentStatus | typeof ANY>[] = [
  { value: ANY, label: 'Any payment' },
  ...PAYMENT_STATUSES.map((s) => ({ value: s, label: statusOf(s).label })),
];
const RECEIVE_OPTIONS: SelectOption<ReceiveStatus | typeof ANY>[] = [
  { value: ANY, label: 'Any goods status' },
  ...RECEIVE_STATUSES.map((s) => ({ value: s, label: statusOf(s).label })),
];

const COLUMNS: Column<PurchaseListItem>[] = [
  {
    key: 'no',
    header: 'Purchase',
    className: 'whitespace-nowrap',
    cell: (p) => (
      <div className="flex flex-col">
        <Link to={`/purchases/${p.id}`} className={linkClass}>
          {p.purchaseNo}
        </Link>
        {p.supplierInvoiceNo ? <span className="text-xs text-muted-foreground">Bill {p.supplierInvoiceNo}</span> : null}
      </div>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (p) => formatBizDate(p.date) },
  { key: 'supplier', header: 'Supplier', cell: (p) => p.supplier.name },
  { key: 'total', header: 'Total', align: 'right', cell: (p) => <Money paisa={toPaisa(p.total)} /> },
  { key: 'due', header: 'Due', align: 'right', cell: (p) => (p.status === 'VOIDED' ? '—' : <Money paisa={toPaisa(p.due)} />) },
  {
    key: 'status',
    header: 'Status',
    cell: (p) =>
      p.status === 'VOIDED' ? (
        <StatusBadge status="VOIDED" />
      ) : (
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <StatusBadge status={p.paymentStatus} />
          <StatusBadge status={p.receiveStatus} />
        </div>
      ),
  },
];

/** Purchases, newest first (FR-A3-02…04). Admin and Manager record; Showroom staff only view. */
export function PurchasesPage() {
  const { can } = useAuth();
  const canWrite = can('purchases.write');
  const canPay = can('payments.out');
  const params = useListParams<'q' | 'paymentStatus' | 'receiveStatus'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const paymentStatus = PAYMENT_STATUSES.find((s) => s === params.get('paymentStatus'));
  const receiveStatus = RECEIVE_STATUSES.find((s) => s === params.get('receiveStatus'));
  const list = usePurchases({
    page: params.page,
    limit: PAGE_SIZE,
    q,
    paymentStatus,
    receiveStatus,
    supplierId: undefined,
    from: undefined,
    to: undefined,
  });
  const filtered = q !== '' || paymentStatus !== undefined || receiveStatus !== undefined;

  return (
    <>
      <PageHeader
        title="Purchases"
        description="What we bought, what has come in and what we still owe for it."
        actions={
          canWrite || canPay ? (
            <>
              {canPay ? (
                <Link to="/purchases/payments" className={buttonVariants({ variant: 'outline' })}>
                  <RiWallet3Line size={18} />
                  Supplier payments
                </Link>
              ) : null}
              {canWrite ? (
                <>
                  <Link to="/purchases/pending" className={buttonVariants({ variant: 'outline' })}>
                    <RiInboxArchiveLine size={18} />
                    Pending products
                  </Link>
                  <Link to="/purchases/new" className={buttonVariants()}>
                    <RiAddLine size={18} />
                    Record purchase
                  </Link>
                </>
              ) : null}
            </>
          ) : null
        }
      />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(p) => p.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search purchase or bill number' }}
        toolbar={
          <>
            <Select
              aria-label="Filter by payment"
              className="w-40"
              value={paymentStatus ?? ANY}
              options={PAYMENT_OPTIONS}
              onValueChange={(v) => params.update({ paymentStatus: v === ANY ? undefined : v })}
            />
            <Select
              aria-label="Filter by goods status"
              className="w-44"
              value={receiveStatus ?? ANY}
              options={RECEIVE_OPTIONS}
              onValueChange={(v) => params.update({ receiveStatus: v === ANY ? undefined : v })}
            />
          </>
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiShoppingBag3Line size={32} />}
            title={filtered ? 'No purchases match' : 'No purchases yet'}
            message={filtered ? 'Try another search or filter.' : canWrite ? 'Record a purchase when goods are bought.' : undefined}
            action={
              !filtered && canWrite ? (
                <Link to="/purchases/new" className={buttonVariants()}>
                  Record purchase
                </Link>
              ) : undefined
            }
          />
        }
      />
    </>
  );
}
