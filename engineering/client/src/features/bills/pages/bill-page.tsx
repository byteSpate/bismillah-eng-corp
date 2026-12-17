import { RiAttachment2, RiCloseLine, RiFilePdf2Line, RiHandCoinLine } from '@remixicon/react';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { MAX_BILL_ATTACHMENTS, type BillView } from '@shared/schemas/bills';
import { toPaisa } from '@shared/units';
import { Button, ConfirmDialog, DataTable, EmptyState, Facts, Money, PageHeader, Skeleton, StatusBadge, buttonVariants, linkClass, toast, type Column } from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { billsApi } from '../api';
import { useAttachToBill, useBill, useVoidBill } from '../queries';

type Line = BillView['lines'][number];
const COLUMNS: Column<Line>[] = [
  {
    key: 'item',
    header: 'Item',
    cell: (l) => (
      <span className="flex flex-col">
        <span className="font-semibold">{l.description}</span>
        <span className="text-xs text-muted-foreground">{l.vendorOrderLineId ? 'On the PO' : 'Not on a PO'}</span>
      </span>
    ),
  },
  { key: 'qty', header: 'Qty', align: 'right', cell: (l) => <span className="tabular-nums">{l.qty}</span> },
  { key: 'rate', header: 'Rate', align: 'right', cell: (l) => <Money paisa={toPaisa(l.rate)} /> },
  { key: 'amount', header: 'Amount', align: 'right', cell: (l) => <Money paisa={toPaisa(l.amount)} /> },
];
const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${String(Math.ceil(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** One supplier bill (FR-B2-02…04): totals, the supplier's file, print, and void while nothing is paid. */
export function BillPage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const found = useBill(id);
  const voidIt = useVoidBill();
  const attach = useAttachToBill();
  const fileInput = useRef<HTMLInputElement>(null);
  const [voiding, setVoiding] = useState(false);
  const bill = found.data;
  if (!bill) return <Skeleton className="h-64 w-full" />;

  const canVoid = bill.status === 'ACTIVE' && bill.paidAmount === '0.00' && can('records.void');
  const canPay = bill.status === 'ACTIVE' && bill.due !== '0.00' && can('payments.out');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={bill.billNo}
        meta={<StatusBadge status={bill.status === 'VOIDED' ? 'VOIDED' : bill.paymentStatus} />}
        description={bill.supplier.name}
        actions={
          <>
            {canPay ? (
              <Link to={`/payments/pay?supplierId=${bill.supplier.id}&billId=${bill.id}`} className={buttonVariants()}>
                <RiHandCoinLine size={18} />
                Pay
              </Link>
            ) : null}
            <Button
              variant="outline"
              onClick={() => {
                billsApi.pdf(bill.id, bill.billNo).catch((err: unknown) => showError(err));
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
            label: 'Supplier',
            value: (
              <Link to={`/suppliers/${bill.supplier.id}`} className={linkClass}>
                {bill.supplier.name}
              </Link>
            ),
          },
          { label: "Supplier's bill no.", value: bill.supplierBillNo ?? '—' },
          {
            label: 'PO issued',
            value: bill.vendorOrder ? (
              <Link to={`/purchasing/orders/${bill.vendorOrder.id}`} className={linkClass}>
                {bill.vendorOrder.poNo}
              </Link>
            ) : (
              '—'
            ),
          },
          {
            label: 'For job',
            value: bill.order ? (
              <Link to={`/jobs/orders/${bill.order.id}`} className={linkClass}>
                {`${bill.order.orderNo}, ${bill.order.title}`}
              </Link>
            ) : (
              '—'
            ),
          },
          { label: 'Date', value: formatBizDate(bill.date) },
          { label: 'Due by', value: bill.dueDate ? formatBizDate(bill.dueDate) : '—' },
          { label: 'Total', value: <Money paisa={toPaisa(bill.total)} /> },
          { label: 'Due', value: <Money paisa={toPaisa(bill.due)} /> },
          { label: 'Recorded by', value: `${bill.createdBy ?? '—'}, ${formatDateTime(bill.createdAt)}` },
        ]}
      />
      {bill.void ? (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          Voided by {bill.void.by} on {formatDateTime(bill.void.at)}: {bill.void.reason}
        </p>
      ) : null}
      <DataTable columns={COLUMNS} rows={bill.lines} rowKey={(l) => l.id} empty={<EmptyState title="No lines" />} />
      <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Subtotal</dt>
        <dd className="text-right">
          <Money paisa={toPaisa(bill.subtotal)} />
        </dd>
        <dt className="text-muted-foreground">VAT</dt>
        <dd className="text-right">
          <Money paisa={toPaisa(bill.vatAmount)} />
        </dd>
        <dt className="font-semibold">Total</dt>
        <dd className="text-right font-semibold">
          <Money paisa={toPaisa(bill.total)} />
        </dd>
      </dl>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold">Supplier&apos;s bill file</h2>
          {bill.attachments.length < MAX_BILL_ATTACHMENTS ? (
            <>
              <input
                ref={fileInput}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                className="sr-only"
                aria-label="Bill file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  attach.mutate({ id: bill.id, file }, { onSuccess: () => toast.success(`${file.name} attached`), onError: (err) => showError(err) });
                }}
              />
              <Button variant="outline" size="sm" disabled={attach.isPending} onClick={() => fileInput.current?.click()}>
                <RiAttachment2 size={18} />
                {attach.isPending ? 'Uploading…' : 'Attach file'}
              </Button>
            </>
          ) : null}
        </div>
        {bill.attachments.length ? (
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
            {bill.attachments.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-4 px-4 py-2 text-sm">
                <button
                  type="button"
                  className={linkClass}
                  onClick={() => {
                    billsApi.file(f.id, f.originalName).catch((err: unknown) => showError(err));
                  }}
                >
                  {f.originalName}
                </button>
                <span className="text-xs text-muted-foreground tabular-nums">{sizeOf(f.size)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No file yet. Attach the supplier&apos;s bill (pdf, jpg or png, up to 10 MB).</p>
        )}
      </section>

      <ConfirmDialog
        open={voiding}
        onOpenChange={(isOpen) => !isOpen && setVoiding(false)}
        title={`Void ${bill.billNo}?`}
        description="It comes off what we owe the supplier, and its quantities can be billed again on the PO. This can’t be undone."
        confirmLabel="Void"
        destructive
        requireReason
        pending={voidIt.isPending}
        onConfirm={(reason) =>
          voidIt.mutate(
            { id: bill.id, reason },
            {
              onSuccess: () => {
                setVoiding(false);
                toast.success(`${bill.billNo} voided`);
              },
              onError: (err) => showError(err),
            },
          )
        }
      />
    </div>
  );
}
