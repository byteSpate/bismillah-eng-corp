import { RiAddLine, RiDownload2Line, RiForbidLine, RiWallet3Line } from '@remixicon/react';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { PAYMENT_METHODS, type PaymentMethod } from '@shared/enums';
import { CUSTOMER_METHOD_LABELS, type PaymentListItem, type PaymentView } from '@shared/schemas/payments';
import { toPaisa } from '@shared/units';
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Facts,
  Field,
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
import { CustomerPicker } from '../../customers/components/customer-picker';
import { paymentsApi } from '../api';
import { ReceiptForm } from '../components/receipt-form';
import { useCustomerDues, usePayment, useReceipts, useVoidPayment } from '../queries';

const money = (d: string) => <Money paisa={toPaisa(d)} />;
const PAGE_SIZE = 25;
const ANY = 'ALL';
const METHOD_OPTIONS: SelectOption<PaymentMethod | typeof ANY>[] = [
  { value: ANY, label: 'Any method' },
  ...PAYMENT_METHODS.map((m) => ({ value: m, label: CUSTOMER_METHOD_LABELS[m] })),
];

const LIST_COLUMNS: Column<PaymentListItem>[] = [
  {
    key: 'no',
    header: 'Receipt',
    className: 'whitespace-nowrap',
    cell: (p) => (
      <div className="flex flex-col">
        <Link to={`/customers/receipts/${p.id}`} className={linkClass}>
          {p.paymentNo}
        </Link>
        {p.reference ? <span className="text-xs text-muted-foreground">Ref {p.reference}</span> : null}
      </div>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (p) => formatBizDate(p.date) },
  { key: 'customer', header: 'Customer', cell: (p) => p.party?.name ?? 'Walk-in' },
  { key: 'method', header: 'Method', cell: (p) => CUSTOMER_METHOD_LABELS[p.method] },
  { key: 'amount', header: 'Amount', align: 'right', cell: (p) => money(p.amount) },
  { key: 'credit', header: 'Left as credit', align: 'right', cell: (p) => (p.unallocated === '0.00' ? '—' : money(p.unallocated)) },
  { key: 'status', header: 'Status', cell: (p) => <StatusBadge status={p.status} /> },
];

/** Money receipts, newest first (FR-A4-06): at the POS and later payments. */
export function ReceiptsPage() {
  const params = useListParams<'q' | 'method'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const method = PAYMENT_METHODS.find((m) => m === params.get('method'));
  const list = useReceipts({ page: params.page, limit: PAGE_SIZE, q, method, status: undefined, customerId: undefined });
  const filtered = q !== '' || method !== undefined;

  return (
    <>
      <PageHeader
        title="Money receipts"
        description="Money from customers: paid at the till, or later against their sales and opening due."
        actions={
          <Link to="/customers/receipts/new" className={buttonVariants()}>
            <RiAddLine size={18} />
            Receive payment
          </Link>
        }
      />
      <DataTable
        columns={LIST_COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(p) => p.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search receipt or reference' }}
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
            title={filtered ? 'No receipts match' : 'No money receipts yet'}
            message={filtered ? 'Try another search or filter.' : 'Receipts appear here when a sale is paid or a customer pays a due.'}
          />
        }
      />
    </>
  );
}

/** Receive payment (app-flow.md §4.4). From a customer or a sale: `?customerId=&saleId=`. */
export function NewReceiptPage() {
  const [search] = useSearchParams();
  const [customerId, setCustomerId] = useState(search.get('customerId') ?? '');
  const dues = useCustomerDues(customerId);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Receive payment"
        description="Money from a customer, placed against what they owe oldest first. Anything left over stays with them as credit."
        actions={
          <Link to={customerId ? `/customers/${customerId}` : '/customers/receipts'} className={buttonVariants({ variant: 'outline' })}>
            Cancel
          </Link>
        }
      />
      {customerId === '' ? (
        <section className="rounded-lg border border-border bg-card p-4 md:max-w-md">
          <Field label="Customer" htmlFor="receipt-customer-search">
            <CustomerPicker id="receipt-customer-search" onPick={(c) => setCustomerId(c.id)} />
          </Field>
        </section>
      ) : dues.data ? (
        <ReceiptForm key={dues.data.customer.id} dues={dues.data} presetSaleId={search.get('saleId') ?? ''} onChangeCustomer={() => setCustomerId('')} />
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </div>
  );
}

type Allocation = PaymentView['allocations'][number];
const ALLOCATION_COLUMNS: Column<Allocation>[] = [
  {
    key: 'doc',
    header: 'Against',
    className: 'whitespace-nowrap',
    cell: (a) =>
      a.docType === 'SALE' || a.docType === 'EXCHANGE' ? (
        <Link to={a.docType === 'EXCHANGE' ? `/sales/exchanges/${a.docId}` : `/sales/${a.docId}`} className={linkClass}>
          {a.no}
        </Link>
      ) : (
        a.no
      ),
  },
  { key: 'date', header: 'Dated', className: 'whitespace-nowrap tabular-nums', cell: (a) => (a.date ? formatBizDate(a.date) : '—') },
  { key: 'amount', header: 'Amount', align: 'right', cell: (a) => money(a.amount) },
];

/** One money receipt (FR-A4-06): what it paid, the credit it left; print, void (Admin). */
export function ReceiptPage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const receipt = usePayment(id);
  const voidRun = useVoidPayment();
  const [voiding, setVoiding] = useState(false);
  const p = receipt.data;
  if (!p) return <Skeleton className="h-64 w-full" />;

  const active = p.status === 'ACTIVE';
  const usingCredit = p.method === 'CREDIT_BALANCE';
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={p.paymentNo}
        meta={<StatusBadge status={p.status} />}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                paymentsApi.pdf(p.id, p.paymentNo).catch((err: unknown) => showError(err));
              }}
            >
              <RiDownload2Line size={18} />
              Receipt PDF
            </Button>
            {active && p.party && can('records.void') ? (
              <Button variant="outline" onClick={() => setVoiding(true)}>
                <RiForbidLine size={18} />
                Void
              </Button>
            ) : null}
          </>
        }
      />
      {p.void ? (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          Voided by {p.void.by} on {formatDateTime(p.void.at)}: {p.void.reason}
        </p>
      ) : null}
      <Facts
        items={[
          {
            label: 'Received from',
            value: p.party ? (
              <Link to={`/customers/${p.party.id}`} className={linkClass}>
                {p.party.name}
              </Link>
            ) : (
              'Walk-in customer'
            ),
          },
          { label: 'Date', value: formatBizDate(p.date) },
          { label: 'Method', value: CUSTOMER_METHOD_LABELS[p.method] },
          { label: 'Reference', value: p.reference ?? '—' },
          { label: 'Amount', value: money(p.amount) },
          { label: 'Against sales', value: money(p.allocated) },
          { label: 'Left as credit', value: money(p.unallocated) },
          { label: 'Received by', value: p.createdBy ?? '—' },
          { label: 'Note', value: p.note ?? '—' },
        ]}
      />
      {usingCredit ? <p className="text-sm text-muted-foreground">No new money came in: this used the customer’s credit from an earlier receipt.</p> : null}

      {p.allocations.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Paid against</h2>
          <DataTable columns={ALLOCATION_COLUMNS} rows={p.allocations} rowKey={(a) => `${a.docType}:${a.docId}`} empty={null} />
        </section>
      ) : null}

      <ConfirmDialog
        open={voiding}
        onOpenChange={(isOpen) => !isOpen && setVoiding(false)}
        title={`Void ${p.paymentNo}?`}
        description={
          usingCredit
            ? 'The sales it paid become due again and the credit it used is free again. This can’t be undone.'
            : 'The sales it paid become due again and the customer owes its amount again. Hand the money back if it was received. This can’t be undone.'
        }
        confirmLabel="Void receipt"
        requireReason
        pending={voidRun.isPending}
        onConfirm={(reason) => {
          voidRun.mutate(
            { id: p.id, reason },
            {
              onSuccess: () => {
                setVoiding(false);
                toast.success(`${p.paymentNo} voided`);
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />
    </div>
  );
}
