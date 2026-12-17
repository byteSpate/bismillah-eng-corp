import { RiBillLine, RiCloseLine, RiEditLine, RiFilePdf2Line, RiInboxLine, RiSendPlaneLine } from '@remixicon/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import type { VendorOrderLineView } from '@shared/schemas/vendor-orders';
import { toPaisa } from '@shared/units';
import { Button, ConfirmDialog, DataTable, EmptyState, Facts, Money, PageHeader, Skeleton, StatusBadge, buttonVariants, linkClass, toast, type Column } from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { useBills } from '../../bills/queries';
import { useStockReceipts } from '../../stock-receipts/queries';
import { vendorOrdersApi } from '../api';
import { useCancelVendorOrder, useIssueVendorOrder, useVendorOrder } from '../queries';

const inStock = (l: VendorOrderLineView) => l.lineType === 'GOODS' && l.product !== null;
const COLUMNS: Column<VendorOrderLineView>[] = [
  {
    key: 'item',
    header: 'Item',
    cell: (l) => (
      <span className="flex flex-col">
        <span className="font-semibold">{l.description}</span>
        <span className="font-mono text-xs text-muted-foreground">{l.product ? `Goods · ${l.product.code}` : l.lineType === 'GOODS' ? 'Site material' : 'Service'}</span>
      </span>
    ),
  },
  { key: 'qty', header: 'Qty', align: 'right', cell: (l) => <span className="tabular-nums">{`${l.qty} ${l.unitLabel}`}</span> },
  { key: 'rate', header: 'Rate', align: 'right', cell: (l) => <Money paisa={toPaisa(l.rate)} /> },
  { key: 'amount', header: 'Amount', align: 'right', cell: (l) => <Money paisa={toPaisa(l.amount)} /> },
  { key: 'billed', header: 'Billed', align: 'right', cell: (l) => <span className="tabular-nums">{l.billedQty}</span> },
  { key: 'received', header: 'Received', align: 'right', cell: (l) => <span className="tabular-nums">{inStock(l) ? l.receivedQty : '—'}</span> },
];

/** One PO issued (FR-B2-01, FR-B2-04): issue, print, make a bill or a stock receipt from it, cancel. */
export function VendorOrderPage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const found = useVendorOrder(id);
  const issue = useIssueVendorOrder();
  const cancel = useCancelVendorOrder();
  const [cancelling, setCancelling] = useState(false);
  const bills = useBills({ page: 1, limit: 100, q: '', vendorOrderId: id }, id !== '');
  const receipts = useStockReceipts({ page: 1, limit: 100, q: '', vendorOrderId: id }, id !== '' && can('stock.manage'));
  const po = found.data;
  if (!po) return <Skeleton className="h-64 w-full" />;

  const open = po.state === 'ISSUED' || po.state === 'PARTLY_BILLED' || po.state === 'BILLED';
  const toBill = open && po.lines.some((l) => Number(l.billedQty) < Number(l.qty));
  const toReceive = open && can('stock.manage') && po.lines.some((l) => inStock(l) && Number(l.receivedQty) < Number(l.qty));
  const untouched = po.lines.every((l) => Number(l.billedQty) === 0 && Number(l.receivedQty) === 0);
  const canCancel = (po.state === 'DRAFT' || po.state === 'ISSUED') && untouched;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={po.poNo}
        meta={<StatusBadge status={po.state} />}
        description={po.supplier.name}
        actions={
          <>
            {po.state === 'DRAFT' ? (
              <>
                <Button
                  disabled={issue.isPending}
                  onClick={() => issue.mutate(po.id, { onSuccess: () => toast.success(`${po.poNo} issued`), onError: (err) => showError(err) })}
                >
                  <RiSendPlaneLine size={18} />
                  Issue
                </Button>
                <Link to={`/purchasing/orders/${po.id}/edit`} className={buttonVariants({ variant: 'outline' })}>
                  <RiEditLine size={18} />
                  Edit
                </Link>
              </>
            ) : null}
            {toBill ? (
              <Link to={`/purchasing/bills/new?vendorOrderId=${po.id}`} className={buttonVariants()}>
                <RiBillLine size={18} />
                Make bill
              </Link>
            ) : null}
            {toReceive ? (
              <Link to={`/stock/receipts/new?vendorOrderId=${po.id}`} className={buttonVariants({ variant: 'outline' })}>
                <RiInboxLine size={18} />
                Receive goods
              </Link>
            ) : null}
            <Button
              variant="outline"
              onClick={() => {
                vendorOrdersApi.pdf(po.id, po.poNo).catch((err: unknown) => showError(err));
              }}
            >
              <RiFilePdf2Line size={18} />
              Print
            </Button>
            {canCancel ? (
              <Button variant="outline" onClick={() => setCancelling(true)}>
                <RiCloseLine size={18} />
                Cancel PO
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
              <Link to={`/suppliers/${po.supplier.id}`} className={linkClass}>
                {po.supplier.name}
              </Link>
            ),
          },
          {
            label: 'For job',
            value: po.order ? (
              <Link to={`/jobs/orders/${po.order.id}`} className={linkClass}>
                {`${po.order.orderNo}, ${po.order.title}`}
              </Link>
            ) : (
              '—'
            ),
          },
          { label: 'Date', value: formatBizDate(po.date) },
          { label: 'Needed by', value: po.expectedDate ? formatBizDate(po.expectedDate) : '—' },
          { label: 'Total', value: <Money paisa={toPaisa(po.total)} /> },
          { label: 'Made by', value: `${po.createdBy ?? '—'}, ${formatDateTime(po.createdAt)}` },
          ...(po.issuedAt ? [{ label: 'Issued', value: formatDateTime(po.issuedAt) }] : []),
          ...(po.terms ? [{ label: 'Terms', value: po.terms }] : []),
        ]}
      />
      {po.cancel ? (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          Cancelled by {po.cancel.by} on {formatDateTime(po.cancel.at)}: {po.cancel.reason}
        </p>
      ) : null}
      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Lines</h2>
        <DataTable columns={COLUMNS} rows={po.lines} rowKey={(l) => l.id} empty={<EmptyState title="No lines" />} />
        <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Subtotal</dt>
          <dd className="text-right">
            <Money paisa={toPaisa(po.subtotal)} />
          </dd>
          <dt className="text-muted-foreground">VAT</dt>
          <dd className="text-right">
            <Money paisa={toPaisa(po.vatAmount)} />
          </dd>
          <dt className="font-semibold">Total</dt>
          <dd className="text-right font-semibold">
            <Money paisa={toPaisa(po.total)} />
          </dd>
        </dl>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Bills</h2>
        {bills.data?.rows.length ? (
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
            {bills.data.rows.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-4 px-4 py-2 text-sm">
                <span className="flex items-center gap-3">
                  <Link to={`/purchasing/bills/${b.id}`} className={linkClass}>
                    {b.billNo}
                  </Link>
                  <span className="text-muted-foreground tabular-nums">{formatBizDate(b.date)}</span>
                  <Money paisa={toPaisa(b.total)} />
                </span>
                <StatusBadge status={b.status === 'VOIDED' ? 'VOIDED' : b.paymentStatus} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No bill yet.</p>
        )}
      </section>

      {can('stock.manage') ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Stock receipts</h2>
          {receipts.data?.rows.length ? (
            <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
              {receipts.data.rows.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-4 px-4 py-2 text-sm">
                  <span className="flex items-center gap-3">
                    <Link to={`/stock/receipts/${r.id}`} className={linkClass}>
                      {r.receiptNo}
                    </Link>
                    <span className="text-muted-foreground tabular-nums">{formatBizDate(r.date)}</span>
                  </span>
                  <StatusBadge status={r.status === 'VOIDED' ? 'VOIDED' : 'RECEIVED'} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing received into stock yet.</p>
          )}
        </section>
      ) : null}

      <ConfirmDialog
        open={cancelling}
        onOpenChange={(isOpen) => !isOpen && setCancelling(false)}
        title={`Cancel ${po.poNo}?`}
        description="No bill or stock receipt can be made from it afterwards. This can’t be undone."
        confirmLabel="Cancel PO"
        destructive
        requireReason
        pending={cancel.isPending}
        onConfirm={(reason) =>
          cancel.mutate(
            { id: po.id, reason },
            {
              onSuccess: () => {
                setCancelling(false);
                toast.success(`${po.poNo} cancelled`);
              },
              onError: (err) => showError(err),
            },
          )
        }
      />
    </div>
  );
}
