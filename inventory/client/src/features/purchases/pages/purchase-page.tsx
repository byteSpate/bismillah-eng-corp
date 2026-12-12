import { RiDownload2Line, RiForbidLine, RiInboxArchiveLine, RiWallet3Line } from '@remixicon/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { SUPPLIER_METHOD_LABELS } from '@shared/schemas/payments';
import type { PurchaseView } from '@shared/schemas/purchases';
import { toPaisa } from '@shared/units';
import { Button, ConfirmDialog, DataTable, Facts, Money, PageHeader, Skeleton, StatusBadge, buttonVariants, linkClass, toast, type Column } from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { purchasesApi } from '../api';
import { ReceiveDialog } from '../components/receive-dialog';
import { usePurchase, useVoidPurchase } from '../queries';

type Item = PurchaseView['items'][number];
const money = (d: string) => <Money paisa={toPaisa(d)} />;

const ITEM_COLUMNS: Column<Item>[] = [
  {
    key: 'product',
    header: 'Product',
    cell: (i) => (
      <span className="flex flex-col">
        <span className="font-semibold">{i.product.name}</span>
        <span className="font-mono text-xs text-muted-foreground">{i.product.code}</span>
      </span>
    ),
  },
  { key: 'ordered', header: 'Ordered', align: 'right', className: 'tabular-nums', cell: (i) => `${i.orderedQty} ${i.product.unit.shortName}` },
  { key: 'received', header: 'Received', align: 'right', className: 'tabular-nums', cell: (i) => i.receivedQty },
  { key: 'unitCost', header: 'Unit cost', align: 'right', cell: (i) => money(i.unitCost) },
  { key: 'discount', header: 'Discount', align: 'right', cell: (i) => (i.discount === '0.00' ? '—' : money(i.discount)) },
  { key: 'amount', header: 'Amount', align: 'right', cell: (i) => money(i.lineTotal) },
  { key: 'landed', header: 'Landed cost', align: 'right', className: 'tabular-nums text-muted-foreground', cell: (i) => i.landedUnitCost },
];

/** One purchase (FR-A3-02…04): items, totals, goods receipts, payments; receive, print, void. */
export function PurchasePage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const purchase = usePurchase(id);
  const voidRun = useVoidPurchase();
  const [open, setOpen] = useState<'receive' | 'void' | null>(null);
  const p = purchase.data;
  if (!p) return <Skeleton className="h-64 w-full" />;

  const active = p.status === 'ACTIVE';
  const itemName = new Map(p.items.map((i) => [i.id, i.product.name]));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={p.purchaseNo}
        meta={
          active ? (
            <>
              <StatusBadge status={p.paymentStatus} />
              <StatusBadge status={p.receiveStatus} />
            </>
          ) : (
            <StatusBadge status="VOIDED" />
          )
        }
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                purchasesApi.pdf(p.id, p.purchaseNo).catch((err: unknown) => showError(err));
              }}
            >
              <RiDownload2Line size={18} />
              PDF
            </Button>
            {active && can('records.void') ? (
              <Button variant="outline" onClick={() => setOpen('void')}>
                <RiForbidLine size={18} />
                Void
              </Button>
            ) : null}
            {active && p.paymentStatus !== 'PAID' && can('payments.out') ? (
              <Link to={`/purchases/payments/new?supplierId=${p.supplier.id}&purchaseId=${p.id}`} className={buttonVariants({ variant: 'outline' })}>
                <RiWallet3Line size={18} />
                Record payment
              </Link>
            ) : null}
            {active && p.receiveStatus !== 'RECEIVED' && can('purchases.write') ? (
              <Button onClick={() => setOpen('receive')}>
                <RiInboxArchiveLine size={18} />
                Receive goods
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
            label: 'Supplier',
            value: can('purchases.write') ? (
              <Link to={`/suppliers/${p.supplier.id}`} className={linkClass}>
                {p.supplier.name}
              </Link>
            ) : (
              p.supplier.name
            ),
          },
          { label: 'Date', value: formatBizDate(p.date) },
          { label: "Supplier's bill", value: p.supplierInvoiceNo ?? '—' },
          { label: 'Recorded by', value: p.createdBy ?? '—' },
          { label: 'Total', value: money(p.total) },
          { label: 'Paid', value: money(p.paidAmount) },
          { label: 'Due', value: money(p.due) },
          { label: 'Note', value: p.note ?? '—' },
        ]}
      />

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Items</h2>
        <DataTable columns={ITEM_COLUMNS} rows={p.items} rowKey={(i) => i.id} empty={null} />
        <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Subtotal</dt>
          <dd className="text-right">{money(p.subtotal)}</dd>
          <dt className="text-muted-foreground">Discount</dt>
          <dd className="text-right">{money(p.discount)}</dd>
          <dt className="text-muted-foreground">VAT</dt>
          <dd className="text-right">{money(p.vatAmount)}</dd>
          <dt className="text-muted-foreground">Other charges</dt>
          <dd className="text-right">{money(p.otherCharges)}</dd>
          <dt className="font-semibold">Total</dt>
          <dd className="text-right font-semibold">{money(p.total)}</dd>
        </dl>
      </section>

      {p.receipts.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Goods receipts</h2>
          <DataTable
            columns={[
              { key: 'no', header: 'Receipt', className: 'whitespace-nowrap', cell: (r) => <span className="font-mono text-xs">{r.receiptNo}</span> },
              { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (r) => formatBizDate(r.date) },
              { key: 'lines', header: 'Received', cell: (r) => r.lines.map((l) => `${itemName.get(l.itemId) ?? 'Item'} × ${l.qty}`).join(', ') },
              { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
            ]}
            rows={p.receipts}
            rowKey={(r) => r.id}
            empty={null}
          />
        </section>
      ) : null}

      {p.payments.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Payments</h2>
          <DataTable
            columns={[
              {
                key: 'no',
                header: 'Voucher',
                className: 'whitespace-nowrap',
                cell: (x) =>
                  can('payments.out') ? (
                    <Link to={`/purchases/payments/${x.id}`} className={linkClass}>
                      {x.paymentNo}
                    </Link>
                  ) : (
                    <span className="font-mono text-xs">{x.paymentNo}</span>
                  ),
              },
              { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (x) => formatBizDate(x.date) },
              { key: 'method', header: 'Method', cell: (x) => SUPPLIER_METHOD_LABELS[x.method] },
              { key: 'amount', header: 'Amount', align: 'right', cell: (x) => money(x.amount) },
              { key: 'status', header: 'Status', cell: (x) => <StatusBadge status={x.status} /> },
            ]}
            rows={p.payments}
            rowKey={(x) => x.id}
            empty={null}
          />
        </section>
      ) : null}

      {open === 'receive' ? <ReceiveDialog purchaseId={p.id} onClose={() => setOpen(null)} /> : null}
      <ConfirmDialog
        open={open === 'void'}
        onOpenChange={(isOpen) => !isOpen && setOpen(null)}
        title={`Void ${p.purchaseNo}?`}
        description="Stock it brought in goes back out and what we owe drops by its total. Money already paid stays with the supplier as an advance. This can't be undone."
        confirmLabel="Void purchase"
        requireReason
        pending={voidRun.isPending}
        onConfirm={(reason) => {
          voidRun.mutate(
            { id: p.id, reason },
            {
              onSuccess: () => {
                setOpen(null);
                toast.success(`${p.purchaseNo} voided`);
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />
    </div>
  );
}
