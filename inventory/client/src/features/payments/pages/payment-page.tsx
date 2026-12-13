import { RiDownload2Line, RiForbidLine } from '@remixicon/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { SUPPLIER_METHOD_LABELS, type PaymentView } from '@shared/schemas/payments';
import { toPaisa } from '@shared/units';
import { Button, ConfirmDialog, DataTable, Facts, Money, PageHeader, Skeleton, StatusBadge, linkClass, toast, type Column } from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { paymentsApi } from '../api';
import { usePayment, useVoidPayment } from '../queries';

type Allocation = PaymentView['allocations'][number];
const money = (d: string) => <Money paisa={toPaisa(d)} />;

const ALLOCATION_COLUMNS: Column<Allocation>[] = [
  {
    key: 'doc',
    header: 'Against',
    className: 'whitespace-nowrap',
    cell: (a) =>
      a.docType === 'PURCHASE' ? (
        <Link to={`/purchases/${a.docId}`} className={linkClass}>
          {a.no}
        </Link>
      ) : (
        a.no
      ),
  },
  { key: 'date', header: 'Dated', className: 'whitespace-nowrap tabular-nums', cell: (a) => (a.date ? formatBizDate(a.date) : '—') },
  { key: 'amount', header: 'Amount', align: 'right', cell: (a) => money(a.amount) },
];

/** One supplier payment (FR-A3-04): what it paid, the advance it left; print, void. */
export function PaymentPage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const payment = usePayment(id);
  const voidRun = useVoidPayment();
  const [voiding, setVoiding] = useState(false);
  const p = payment.data;
  if (!p) return <Skeleton className="h-64 w-full" />;

  const active = p.status === 'ACTIVE';
  const usingAdvance = p.method === 'CREDIT_BALANCE';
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
              PDF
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
            label: 'Paid to',
            value: p.party ? (
              <Link to={`/suppliers/${p.party.id}`} className={linkClass}>
                {p.party.name}
              </Link>
            ) : (
              '—'
            ),
          },
          { label: 'Date', value: formatBizDate(p.date) },
          { label: 'Method', value: SUPPLIER_METHOD_LABELS[p.method] },
          { label: 'Reference', value: p.reference ?? '—' },
          { label: 'Amount', value: money(p.amount) },
          { label: 'Against purchases', value: money(p.allocated) },
          { label: 'Left as advance', value: money(p.unallocated) },
          { label: 'Recorded by', value: p.createdBy ?? '—' },
          { label: 'Note', value: p.note ?? '—' },
        ]}
      />
      {usingAdvance ? <p className="text-sm text-muted-foreground">No new money moved: this used money already paid to the supplier ahead.</p> : null}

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
          usingAdvance
            ? 'The purchases it paid become due again and the advance it used is free again. This can’t be undone.'
            : 'The purchases it paid become due again and what we owe goes back up by its amount. This can’t be undone.'
        }
        confirmLabel="Void payment"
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
