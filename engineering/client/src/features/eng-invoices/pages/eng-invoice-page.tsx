import { RiCloseLine, RiFilePdf2Line, RiHandCoinLine } from '@remixicon/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import type { EngInvoiceLineView } from '@shared/schemas/eng-invoices';
import { toPaisa } from '@shared/units';
import { Button, ConfirmDialog, DataTable, EmptyState, Facts, Money, PageHeader, Skeleton, StatusBadge, buttonVariants, linkClass, toast, type Column } from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { engInvoicesApi } from '../api';
import { useEngInvoice, useVoidEngInvoice } from '../queries';

const COLUMNS: Column<EngInvoiceLineView>[] = [
  {
    key: 'item',
    header: 'Item',
    cell: (l) => (
      <span className="flex flex-col">
        <span className="font-semibold">{l.description}</span>
        <span className="text-xs text-muted-foreground">
          {l.challan ? (
            <Link to={`/jobs/challans/${l.challan.id}`} className={linkClass}>
              {l.challan.challanNo}
            </Link>
          ) : l.orderLineId ? (
            'Service on the order'
          ) : (
            'Extra service'
          )}
        </span>
      </span>
    ),
  },
  { key: 'qty', header: 'Qty', align: 'right', cell: (l) => <span className="tabular-nums">{`${l.qty} ${l.unitLabel}`}</span> },
  { key: 'rate', header: 'Rate', align: 'right', cell: (l) => <Money paisa={toPaisa(l.rate)} /> },
  { key: 'amount', header: 'Amount', align: 'right', cell: (l) => <Money paisa={toPaisa(l.amount)} /> },
];

/** One Engineering invoice (FR-B1-05, FR-B1-08): totals, print, and void while nothing is paid. */
export function EngInvoicePage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const found = useEngInvoice(id);
  const voidIt = useVoidEngInvoice();
  const [voiding, setVoiding] = useState(false);
  const inv = found.data;
  if (!inv) return <Skeleton className="h-64 w-full" />;

  const canVoid = inv.status === 'ACTIVE' && inv.paidAmount === '0.00' && can('records.void');
  const canReceive = inv.status === 'ACTIVE' && inv.due !== '0.00' && can('payments.in');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={inv.invoiceNo}
        meta={<StatusBadge status={inv.status === 'VOIDED' ? 'VOIDED' : inv.paymentStatus} />}
        actions={
          <>
            {canReceive ? (
              <Link to={`/payments/receive?customerId=${inv.customer.id}&invoiceId=${inv.id}`} className={buttonVariants()}>
                <RiHandCoinLine size={18} />
                Receive payment
              </Link>
            ) : null}
            <Button
              variant="outline"
              onClick={() => {
                engInvoicesApi.pdf(inv.id, inv.invoiceNo).catch((err: unknown) => showError(err));
              }}
            >
              <RiFilePdf2Line size={18} />
              Print
            </Button>
            {canVoid ? (
              <Button variant="outline" onClick={() => setVoiding(true)}>
                <RiCloseLine size={18} />
                Void
              </Button>
            ) : null}
          </>
        }
      />
      <Facts
        items={[
          {
            label: 'Order',
            value: (
              <Link to={`/jobs/orders/${inv.order.id}`} className={linkClass}>
                {`${inv.order.orderNo}, ${inv.order.title}`}
              </Link>
            ),
          },
          {
            label: 'Customer',
            value: (
              <Link to={`/customers/${inv.customer.id}`} className={linkClass}>
                {inv.customer.name}
              </Link>
            ),
          },
          { label: 'Date', value: formatBizDate(inv.date) },
          { label: 'Due by', value: inv.dueDate ? formatBizDate(inv.dueDate) : '—' },
          { label: 'Total', value: <Money paisa={toPaisa(inv.total)} /> },
          { label: 'Due', value: <Money paisa={toPaisa(inv.due)} /> },
          { label: 'Made by', value: `${inv.createdBy ?? '—'}, ${formatDateTime(inv.createdAt)}` },
          ...(inv.note ? [{ label: 'Note', value: inv.note }] : []),
        ]}
      />
      {inv.void ? (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          Voided by {inv.void.by} on {formatDateTime(inv.void.at)}: {inv.void.reason}
        </p>
      ) : null}
      <DataTable columns={COLUMNS} rows={inv.lines} rowKey={(l) => l.id} empty={<EmptyState title="No lines" />} />
      <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Subtotal</dt>
        <dd className="text-right">
          <Money paisa={toPaisa(inv.subtotal)} />
        </dd>
        {inv.discount !== '0.00' ? (
          <>
            <dt className="text-muted-foreground">Discount</dt>
            <dd className="text-right">
              <Money paisa={-toPaisa(inv.discount)} />
            </dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">{`VAT ${inv.vatRate}%`}</dt>
        <dd className="text-right">
          <Money paisa={toPaisa(inv.vatAmount)} />
        </dd>
        <dt className="font-semibold">Total</dt>
        <dd className="text-right font-semibold">
          <Money paisa={toPaisa(inv.total)} />
        </dd>
      </dl>

      <ConfirmDialog
        open={voiding}
        onOpenChange={(isOpen) => !isOpen && setVoiding(false)}
        title={`Void ${inv.invoiceNo}?`}
        description="It comes off what the customer owes, and its challans and services can be billed again. This can’t be undone."
        confirmLabel="Void"
        destructive
        requireReason
        pending={voidIt.isPending}
        onConfirm={(reason) =>
          voidIt.mutate(
            { id: inv.id, reason },
            {
              onSuccess: () => {
                setVoiding(false);
                toast.success(`${inv.invoiceNo} voided`);
              },
              onError: (err) => showError(err),
            },
          )
        }
      />
    </div>
  );
}
