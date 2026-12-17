import { RiFileList3Line } from '@remixicon/react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { PAYMENT_STATUSES, type PaymentStatus } from '@shared/enums';
import type { EngInvoiceListItem } from '@shared/schemas/eng-invoices';
import { toPaisa } from '@shared/units';
import { DataTable, EmptyState, Money, PageHeader, Select, StatusBadge, buttonVariants, linkClass, type Column, type SelectOption } from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useEngInvoices } from '../queries';

const PAGE_SIZE = 25;
const PAYMENT_LABELS: Record<PaymentStatus, string> = { DUE: 'Due', PARTIAL: 'Partly paid', PAID: 'Paid' };
const PAYMENT_OPTIONS: SelectOption<PaymentStatus | 'ALL'>[] = [{ value: 'ALL', label: 'Any payment' }, ...PAYMENT_STATUSES.map((s) => ({ value: s, label: PAYMENT_LABELS[s] }))];

const COLUMNS: Column<EngInvoiceListItem>[] = [
  {
    key: 'no',
    header: 'Invoice',
    className: 'whitespace-nowrap',
    cell: (i) => (
      <Link to={`/jobs/invoices/${i.id}`} className={linkClass}>
        {i.invoiceNo}
      </Link>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (i) => formatBizDate(i.date) },
  {
    key: 'order',
    header: 'Order',
    cell: (i) => (
      <span className="flex flex-col">
        <Link to={`/jobs/orders/${i.order.id}`} className={linkClass}>
          {i.order.orderNo}
        </Link>
        <span className="text-xs text-muted-foreground">{i.customer.name}</span>
      </span>
    ),
  },
  { key: 'total', header: 'Total', align: 'right', cell: (i) => <Money paisa={toPaisa(i.total)} /> },
  { key: 'due', header: 'Due', align: 'right', cell: (i) => <Money paisa={toPaisa(i.due)} /> },
  { key: 'status', header: 'Status', cell: (i) => <StatusBadge status={i.status === 'VOIDED' ? 'VOIDED' : i.paymentStatus} /> },
];

/** Engineering invoices, newest first (FR-B1-05). Made from an order. Admin only. */
export function EngInvoicesPage() {
  const params = useListParams<'q' | 'payment'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const paymentStatus = PAYMENT_STATUSES.find((s) => s === params.get('payment'));
  const list = useEngInvoices({ page: params.page, limit: PAGE_SIZE, q, paymentStatus, ...(paymentStatus ? { status: 'ACTIVE' as const } : {}) });
  const filtered = q !== '' || paymentStatus !== undefined;

  return (
    <>
      <PageHeader title="Invoices" description="What customers owe for their jobs. Make an invoice from an order's page." />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(i) => i.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search invoice number' }}
        toolbar={
          <Select aria-label="Filter by payment" className="w-44" value={paymentStatus ?? 'ALL'} options={PAYMENT_OPTIONS} onValueChange={(v) => params.update({ payment: v === 'ALL' ? undefined : v })} />
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiFileList3Line size={32} />}
            title={filtered ? 'No invoices match' : 'No invoices yet'}
            message={filtered ? 'Try another number or filter.' : 'Open an order and choose Make invoice to bill its challans and services.'}
            action={
              filtered ? undefined : (
                <Link to="/jobs/orders" className={buttonVariants({ variant: 'outline' })}>
                  Go to orders
                </Link>
              )
            }
          />
        }
      />
    </>
  );
}
