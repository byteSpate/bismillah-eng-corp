import { RiCheckLine, RiCloseLine, RiDownload2Line, RiRefund2Line } from '@remixicon/react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { CASH_PAYMENT_METHODS, REFUND_STATUSES, type RefundStatus } from '@shared/enums';
import type { CustomerView } from '@shared/schemas/parties';
import { CUSTOMER_METHOD_LABELS } from '@shared/schemas/payments';
import type { RefundListItem } from '@shared/schemas/refunds';
import { toPaisa } from '@shared/units';
import {
  Button,
  ConfirmDialog,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  EmptyState,
  Facts,
  Field,
  Input,
  Money,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  buttonVariants,
  linkClass,
  statusOf,
  toast,
  type Column,
  type SelectOption,
} from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { ApiError } from '../../../lib/http';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useAuth } from '../../auth/auth-provider';
import { CustomerPicker } from '../../customers/components/customer-picker';
import { useCustomerDues } from '../../payments/queries';
import { newRequestKey } from '../../purchases/api';
import { refundsApi, type RefundMethod } from '../api';
import { useApproveRefund, useRefund, useRefunds, useRejectRefund, useRequestRefund } from '../queries';

const PAGE_SIZE = 25;
const ANY = 'ALL';
const STATUS_OPTIONS: SelectOption<RefundStatus | typeof ANY>[] = [
  { value: ANY, label: 'Any status' },
  ...REFUND_STATUSES.map((s) => ({ value: s, label: statusOf(s).label })),
];
const METHOD_OPTIONS: SelectOption<RefundMethod>[] = CASH_PAYMENT_METHODS.map((m) => ({ value: m, label: CUSTOMER_METHOD_LABELS[m] }));
const FIELDS = ['customerId', 'amount', 'reason'];
const money = (d: string) => <Money paisa={toPaisa(d)} />;

const COLUMNS: Column<RefundListItem>[] = [
  {
    key: 'no',
    header: 'Refund',
    className: 'whitespace-nowrap',
    cell: (r) => (
      <Link to={`/sales/refunds/${r.id}`} className={linkClass}>
        {r.refundNo}
      </Link>
    ),
  },
  { key: 'date', header: 'Asked', className: 'whitespace-nowrap tabular-nums', cell: (r) => formatDateTime(r.createdAt) },
  {
    key: 'customer',
    header: 'Customer',
    cell: (r) => (
      <span className="flex flex-col">
        <span>{r.customer.name}</span>
        {r.customer.phone ? <span className="text-xs text-muted-foreground">{r.customer.phone}</span> : null}
      </span>
    ),
  },
  { key: 'from', header: 'From', className: 'whitespace-nowrap', cell: (r) => r.exchange?.exchangeNo ?? 'Credit' },
  { key: 'by', header: 'Asked by', cell: (r) => r.requestedBy ?? '—' },
  { key: 'amount', header: 'Amount', align: 'right', cell: (r) => money(r.amount) },
  { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
];

/** Cash refund requests (FR-A5-04). Everyone sees them; only Admin decides. */
export function RefundsPage() {
  const { can } = useAuth();
  const params = useListParams<'q' | 'status'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const status = REFUND_STATUSES.find((s) => s === params.get('status'));
  const list = useRefunds({ page: params.page, limit: PAGE_SIZE, q, status, customerId: undefined });
  const filtered = q !== '' || status !== undefined;

  return (
    <>
      <PageHeader
        title="Refunds"
        description={can('refunds.decide') ? 'Cash refunds waiting for you, and those decided.' : 'Cash refunds asked for. Admin approves or rejects them.'}
        actions={
          <Link to="/sales/refunds/new" className={buttonVariants()}>
            <RiRefund2Line size={18} />
            Refund credit
          </Link>
        }
      />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(r) => r.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search refund number' }}
        toolbar={
          <Select
            aria-label="Filter by status"
            className="w-40"
            value={status ?? ANY}
            options={STATUS_OPTIONS}
            onValueChange={(v) => params.update({ status: v === ANY ? undefined : v })}
          />
        }
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiRefund2Line size={32} />}
            title={filtered ? 'No refunds match' : 'No refunds yet'}
            message={filtered ? 'Try another search or filter.' : undefined}
          />
        }
      />
    </>
  );
}

/** Ask to pay out credit a customer already holds (FR-A5-04), up to that credit. */
export function NewRefundPage() {
  const navigate = useNavigate();
  const request = useRequestRefund();
  const [key, setKey] = useState(newRequestKey);
  const [customer, setCustomer] = useState<CustomerView | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const dues = useCustomerDues(customer?.id ?? '');
  const credit = customer ? dues.data?.credit : undefined;

  const submit = () => {
    if (!customer) {
      setErrors({ customerId: 'Pick the customer' });
      return;
    }
    request.mutate(
      { input: { customerId: customer.id, amount: amount.trim(), reason: reason.trim() }, key },
      {
        onSuccess: (r) => {
          setKey(newRequestKey());
          toast.success(`${r.refundNo} sent to Admin`);
          void navigate(`/sales/refunds/${r.id}`);
        },
        onError: (err) => {
          if (!(err instanceof ApiError)) {
            showError(err);
            return;
          }
          const placed = err.details.filter((d) => FIELDS.includes(d.path));
          setErrors(Object.fromEntries(placed.map((d) => [d.path, d.message])));
          if (placed.length < err.details.length || err.details.length === 0) toast.error(err.message);
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Refund credit" description="Ask Admin to pay a customer's credit back in cash. Until it is decided, the amount is held." />
      <section className="flex max-w-xl flex-col gap-4 rounded-lg border border-border bg-card p-4">
        {customer ? (
          <div className="flex items-center justify-between gap-3">
            <span className="flex flex-col">
              <span className="font-semibold">{customer.name}</span>
              <span className="text-xs text-muted-foreground">
                {[customer.code, customer.phone].filter((v) => v).join(' · ')} · credit {credit === undefined ? '…' : <Money paisa={toPaisa(credit)} />}
              </span>
            </span>
            <Button variant="ghost" size="sm" onClick={() => setCustomer(null)}>
              Another customer
            </Button>
          </div>
        ) : (
          <Field label="Customer" htmlFor="refund-customer" error={errors.customerId}>
            <CustomerPicker
              id="refund-customer"
              invalid={Boolean(errors.customerId)}
              onPick={(c) => {
                setCustomer(c);
                setErrors({});
              }}
            />
          </Field>
        )}
        <Field label="Amount" htmlFor="refund-amount" hint={credit ? `Up to ${credit}` : undefined} error={errors.amount}>
          <Input
            id="refund-amount"
            inputMode="decimal"
            className="text-right tabular-nums sm:w-48"
            aria-invalid={Boolean(errors.amount)}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Reason" htmlFor="refund-reason" error={errors.reason}>
          <Textarea id="refund-reason" aria-invalid={Boolean(errors.reason)} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Button className="self-start" disabled={request.isPending} onClick={submit}>
          <RiRefund2Line size={18} />
          {request.isPending ? 'Sending…' : 'Ask for refund'}
        </Button>
      </section>
    </div>
  );
}

/** Admin pays the refund out: the method and reference go on the voucher. */
function ApproveDialog({ refund, onClose }: { refund: { id: string; refundNo: string; amount: string; customer: string }; onClose: () => void }) {
  const approve = useApproveRefund();
  const [method, setMethod] = useState<RefundMethod>('CASH');
  const [reference, setReference] = useState('');
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>Approve {refund.refundNo}?</DialogTitle>
        <DialogDescription>
          Pay {refund.customer} <Money paisa={toPaisa(refund.amount)} />. A refund voucher is made, and it can&apos;t be voided.
        </DialogDescription>
        <div className="flex flex-col gap-4">
          <Field label="Paid by" htmlFor="refund-method">
            <Select id="refund-method" aria-label="Paid by" value={method} options={METHOD_OPTIONS} onValueChange={setMethod} />
          </Field>
          {method !== 'CASH' ? (
            <Field label="Reference" htmlFor="refund-reference" hint="Transaction or cheque no.">
              <Input id="refund-reference" value={reference} onChange={(e) => setReference(e.target.value)} />
            </Field>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={approve.isPending}
            onClick={() =>
              approve.mutate(
                { id: refund.id, method, reference: method === 'CASH' ? null : reference.trim() || null },
                {
                  onSuccess: (r) => {
                    toast.success(`${r.refundNo} approved${r.payment ? `: voucher ${r.payment.paymentNo}` : ''}`);
                    onClose();
                  },
                  onError: (err) => showError(err),
                },
              )
            }
          >
            {approve.isPending ? 'Paying…' : 'Approve and pay'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One refund request (FR-A5-04): Admin approves (pays out) or rejects (stays as credit). */
export function RefundPage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const refund = useRefund(id);
  const reject = useRejectRefund();
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const r = refund.data;
  if (!r) return <Skeleton className="h-64 w-full" />;

  const waiting = r.status === 'REQUESTED';
  const decider = can('refunds.decide');
  const payment = r.payment;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={r.refundNo}
        meta={<StatusBadge status={r.status} />}
        actions={
          <>
            {payment && can('payments.out') ? (
              <Button
                variant="outline"
                onClick={() => {
                  refundsApi.voucherPdf(payment.id, payment.paymentNo).catch((err: unknown) => showError(err));
                }}
              >
                <RiDownload2Line size={18} />
                Refund voucher
              </Button>
            ) : null}
            {waiting && decider ? (
              <>
                <Button variant="outline" onClick={() => setRejecting(true)}>
                  <RiCloseLine size={18} />
                  Reject
                </Button>
                <Button onClick={() => setApproving(true)}>
                  <RiCheckLine size={18} />
                  Approve
                </Button>
              </>
            ) : null}
          </>
        }
      />
      {waiting && !decider ? (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          Waiting for Admin. Until then the amount is held from the customer&apos;s credit.
        </p>
      ) : null}
      <Facts
        items={[
          {
            label: 'Customer',
            value: (
              <Link to={`/customers/${r.customer.id}`} className={linkClass}>
                {r.customer.name}
              </Link>
            ),
          },
          { label: 'Phone', value: r.customer.phone ?? '—' },
          { label: 'Amount', value: money(r.amount) },
          {
            label: 'From',
            value: r.exchange ? (
              <Link to={`/sales/exchanges/${r.exchange.id}`} className={linkClass}>
                {r.exchange.exchangeNo}
              </Link>
            ) : (
              'Credit the customer holds'
            ),
          },
          { label: 'Reason', value: r.reason },
          { label: 'Asked by', value: `${r.requestedBy ?? '—'}, ${formatDateTime(r.createdAt)}` },
          ...(r.decidedAt ? [{ label: 'Decided by', value: `${r.decidedBy ?? '—'}, ${formatDateTime(r.decidedAt)}` }] : []),
          ...(r.decisionNote ? [{ label: 'Note', value: r.decisionNote }] : []),
          ...(payment
            ? [
                { label: 'Voucher', value: `${payment.paymentNo}, ${formatBizDate(payment.date)}` },
                { label: 'Paid by', value: `${CUSTOMER_METHOD_LABELS[payment.method]}${payment.reference ? ` (${payment.reference})` : ''}` },
              ]
            : []),
        ]}
      />

      {approving ? (
        <ApproveDialog refund={{ id: r.id, refundNo: r.refundNo, amount: r.amount, customer: r.customer.name }} onClose={() => setApproving(false)} />
      ) : null}
      <ConfirmDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title={`Reject ${r.refundNo}?`}
        description={`No cash is paid. The ${r.amount} stays as ${r.customer.name}'s credit.`}
        confirmLabel="Reject refund"
        destructive
        requireReason
        pending={reject.isPending}
        onConfirm={(note) => {
          reject.mutate(
            { id: r.id, note },
            {
              onSuccess: () => {
                setRejecting(false);
                toast.success(`${r.refundNo} rejected`);
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />
    </div>
  );
}
