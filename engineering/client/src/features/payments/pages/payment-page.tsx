import { RiFilePdf2Line, RiForbidLine } from '@remixicon/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { CUSTOMER_METHOD_LABELS, SUPPLIER_METHOD_LABELS, type PaymentView } from '@shared/schemas/payments';
import { toPaisa } from '@shared/units';
import { Button, ConfirmDialog, DataTable, Facts, Money, PageHeader, Skeleton, StatusBadge, linkClass, toast, type Column } from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { paymentsApi } from '../api';
import { usePayment, useVoidPayment } from '../queries';

type Allocation = PaymentView['allocations'][number];
const money = (d: string) => <Money paisa={toPaisa(d)} />;
const hrefOf = (a: Allocation): string | null => (a.docType === 'ENG_INVOICE' ? `/jobs/invoices/${a.docId}` : a.docType === 'BILL' ? `/purchasing/bills/${a.docId}` : null);

const ALLOCATION_COLUMNS: Column<Allocation>[] = [
  {
    key: 'doc',
    header: 'Against',
    className: 'whitespace-nowrap',
    cell: (a) => {
      const href = hrefOf(a);
      return href ? (
        <Link to={href} className={linkClass}>
          {a.no}
        </Link>
      ) : (
        a.no
      );
    },
  },
  { key: 'date', header: 'Dated', className: 'whitespace-nowrap tabular-nums', cell: (a) => (a.date ? formatBizDate(a.date) : '—') },
  { key: 'amount', header: 'Amount', align: 'right', cell: (a) => money(a.amount) },
];

/** One money receipt or payment voucher (FR-B7-02): what it paid, the credit or advance it left; print, void. */
export function PaymentPage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const payment = usePayment(id);
  const voidRun = useVoidPayment();
  const [voiding, setVoiding] = useState(false);
  const p = payment.data;
  if (!p) return <Skeleton className="h-64 w-full" />;

  const out = p.direction === 'OUT';
  const active = p.status === 'ACTIVE';
  const usingAhead = p.method === 'CREDIT_BALANCE';
  const docs = out ? 'bills' : 'invoices';
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={p.paymentNo}
        meta={<StatusBadge status={p.status} />}
        description={out ? 'Payment voucher' : 'Money receipt'}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                paymentsApi.pdf(p.id, p.paymentNo).catch((err: unknown) => showError(err));
              }}
            >
              <RiFilePdf2Line size={18} />
              Print
            </Button>
            {active && can('records.void') ? (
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
            label: out ? 'Paid to' : 'Received from',
            value: (
              <Link to={`/${out ? 'suppliers' : 'customers'}/${p.party.id}`} className={linkClass}>
                {p.party.name}
              </Link>
            ),
          },
          { label: 'Date', value: formatBizDate(p.date) },
          { label: 'Method', value: (out ? SUPPLIER_METHOD_LABELS : CUSTOMER_METHOD_LABELS)[p.method] },
          { label: 'Reference', value: p.reference ?? '—' },
          { label: 'Amount', value: money(p.amount) },
          { label: `Against ${docs}`, value: money(p.allocated) },
          { label: out ? 'Left as advance' : 'Left as credit', value: money(p.unallocated) },
          { label: 'Recorded by', value: p.createdBy ?? '—' },
          { label: 'Note', value: p.note ?? '—' },
        ]}
      />
      {usingAhead ? (
        <p className="text-sm text-muted-foreground">
          {out ? 'No new money moved: this used money already paid to the supplier ahead.' : 'No new money moved: this used credit the customer already had.'}
        </p>
      ) : null}

      {p.allocations.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">{out ? 'Paid against' : 'Received against'}</h2>
          <DataTable columns={ALLOCATION_COLUMNS} rows={p.allocations} rowKey={(a) => `${a.docType}:${a.docId}`} empty={null} />
        </section>
      ) : null}

      <ConfirmDialog
        open={voiding}
        onOpenChange={(isOpen) => !isOpen && setVoiding(false)}
        title={`Void ${p.paymentNo}?`}
        description={`The ${docs} it paid become due again${out ? '' : ' (a Paid job goes back to Invoiced)'}. This can’t be undone.`}
        confirmLabel={out ? 'Void payment' : 'Void receipt'}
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
