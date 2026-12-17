import { RiAttachment2, RiEditLine, RiFileList3Line, RiFilePdf2Line, RiShoppingBag3Line, RiStickyNoteLine, RiTruckLine } from '@remixicon/react';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { ORDER_KIND_LABELS } from '@shared/enums';
import { MAX_ORDER_ATTACHMENTS, type CustomerOrderLineView } from '@shared/schemas/customer-orders';
import { toPaisa } from '@shared/units';
import {
  Button,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  EmptyState,
  Facts,
  Field,
  Money,
  PageHeader,
  Skeleton,
  StatusBadge,
  Textarea,
  buttonVariants,
  linkClass,
  toast,
  type Column,
} from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { useChallans } from '../../challans/queries';
import { useEngInvoices } from '../../eng-invoices/queries';
import { useVendorOrders } from '../../vendor-orders/queries';
import { showError } from '../../../lib/errors';
import { customerOrdersApi } from '../api';
import { useAttachToOrder, useCustomerOrder, useUpdateCustomerOrder } from '../queries';

const COLUMNS: Column<CustomerOrderLineView>[] = [
  {
    key: 'item',
    header: 'Item',
    cell: (l) => (
      <span className="flex flex-col">
        <span className="font-semibold">{l.description}</span>
        <span className="font-mono text-xs text-muted-foreground">{l.product ? `Goods · ${l.product.code}` : 'Service'}</span>
      </span>
    ),
  },
  { key: 'qty', header: 'Qty', align: 'right', cell: (l) => <span className="tabular-nums">{`${l.qty} ${l.unitLabel}`}</span> },
  { key: 'rate', header: 'Rate', align: 'right', cell: (l) => <Money paisa={toPaisa(l.rate)} /> },
  { key: 'amount', header: 'Amount', align: 'right', cell: (l) => <Money paisa={toPaisa(l.amount)} /> },
  { key: 'delivered', header: 'Delivered', align: 'right', cell: (l) => <span className="tabular-nums">{l.product ? l.deliveredQty : '—'}</span> },
  { key: 'remaining', header: 'Remaining', align: 'right', cell: (l) => <span className="tabular-nums">{l.product ? l.remainingQty : '—'}</span> },
];

const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${String(Math.ceil(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** One order (FR-B1-01…03, FR-B1-07, FR-B1-08): lines with delivered and remaining, the PO file, the summary PDF. */
export function CustomerOrderPage() {
  const id = useParams().id ?? '';
  const found = useCustomerOrder(id);
  const attach = useAttachToOrder();
  const update = useUpdateCustomerOrder();
  const fileInput = useRef<HTMLInputElement>(null);
  const [editingNote, setEditingNote] = useState(false);
  const [note, setNote] = useState('');
  const challans = useChallans({ page: 1, limit: 100, q: '', orderId: id }, id !== '');
  const invoices = useEngInvoices({ page: 1, limit: 100, q: '', orderId: id }, id !== '');
  const purchases = useVendorOrders({ page: 1, limit: 100, q: '', orderId: id }, id !== '');
  const o = found.data;
  if (!o) return <Skeleton className="h-64 w-full" />;

  const canAttach = o.attachments.length < MAX_ORDER_ATTACHMENTS;
  const toDeliver = o.status === 'ACTIVE' && o.lines.some((l) => l.lineType === 'GOODS' && Number(l.remainingQty) > 0);
  const toBill =
    o.status === 'ACTIVE' &&
    ((challans.data?.rows ?? []).some((c) => c.status === 'ACTIVE' && !c.invoiced) || o.lines.some((l) => l.lineType === 'SERVICE' && Number(l.invoicedQty) < Number(l.qty)));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={o.orderNo}
        meta={<StatusBadge status={o.status === 'VOIDED' ? 'VOIDED' : o.state} />}
        description={o.title}
        actions={
          <>
            {toDeliver ? (
              <Link to={`/jobs/challans/new?orderId=${o.id}`} className={buttonVariants()}>
                <RiTruckLine size={18} />
                Make challan
              </Link>
            ) : null}
            {toBill ? (
              <Link to={`/jobs/invoices/new?orderId=${o.id}`} className={buttonVariants({ variant: toDeliver ? 'outline' : 'default' })}>
                <RiFileList3Line size={18} />
                Make invoice
              </Link>
            ) : null}
            <Button
              variant="outline"
              onClick={() => {
                customerOrdersApi.pdf(o.id, o.orderNo).catch((err: unknown) => showError(err));
              }}
            >
              <RiFilePdf2Line size={18} />
              Print summary
            </Button>
            {o.editable ? (
              <Link to={`/jobs/orders/${o.id}/edit`} className={buttonVariants({ variant: 'outline' })}>
                <RiEditLine size={18} />
                Edit
              </Link>
            ) : (
              <Button
                variant="outline"
                onClick={() => {
                  setNote(o.note ?? '');
                  setEditingNote(true);
                }}
              >
                <RiStickyNoteLine size={18} />
                Edit note
              </Button>
            )}
          </>
        }
      />
      <Facts
        items={[
          {
            label: 'Customer',
            value: (
              <Link to={`/customers/${o.customer.id}`} className={linkClass}>
                {o.customer.name}
              </Link>
            ),
          },
          { label: 'Kind', value: ORDER_KIND_LABELS[o.kind] },
          ...(o.customerPoNo ? [{ label: 'Customer PO', value: `${o.customerPoNo}${o.poDate ? `, ${formatBizDate(o.poDate)}` : ''}` }] : []),
          { label: 'Delivery by', value: o.deliveryDate ? formatBizDate(o.deliveryDate) : '—' },
          ...(o.siteAddress ? [{ label: 'Site', value: o.siteAddress }] : []),
          { label: 'Total before VAT', value: <Money paisa={toPaisa(o.subtotal)} /> },
          { label: 'Recorded by', value: `${o.createdBy ?? '—'}, ${formatDateTime(o.createdAt)}` },
          ...(o.note ? [{ label: 'Note', value: o.note }] : []),
        ]}
      />
      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Lines</h2>
        <DataTable columns={COLUMNS} rows={o.lines} rowKey={(l) => l.id} empty={<EmptyState title="No lines on this order" />} />
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Challans</h2>
        {challans.data?.rows.length ? (
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
            {challans.data.rows.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-4 px-4 py-2 text-sm">
                <span className="flex items-center gap-3">
                  <Link to={`/jobs/challans/${c.id}`} className={linkClass}>
                    {c.challanNo}
                  </Link>
                  <span className="text-muted-foreground tabular-nums">{formatBizDate(c.date)}</span>
                </span>
                <StatusBadge status={c.status === 'ACTIVE' && c.invoiced ? 'INVOICED' : c.status} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing delivered yet.</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Invoices</h2>
        {invoices.data?.rows.length ? (
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
            {invoices.data.rows.map((inv) => (
              <li key={inv.id} className="flex items-center justify-between gap-4 px-4 py-2 text-sm">
                <span className="flex items-center gap-3">
                  <Link to={`/jobs/invoices/${inv.id}`} className={linkClass}>
                    {inv.invoiceNo}
                  </Link>
                  <span className="text-muted-foreground tabular-nums">{formatBizDate(inv.date)}</span>
                  <Money paisa={toPaisa(inv.total)} />
                </span>
                <StatusBadge status={inv.status === 'VOIDED' ? 'VOIDED' : inv.paymentStatus} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing billed yet.</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold">PO issued for this job</h2>
          {o.status === 'ACTIVE' ? (
            <Link to={`/purchasing/orders/new?orderId=${o.id}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              <RiShoppingBag3Line size={18} />
              Issue PO
            </Link>
          ) : null}
        </div>
        {purchases.data?.rows.length ? (
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
            {purchases.data.rows.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-4 px-4 py-2 text-sm">
                <span className="flex items-center gap-3">
                  <Link to={`/purchasing/orders/${p.id}`} className={linkClass}>
                    {p.poNo}
                  </Link>
                  <span className="text-muted-foreground">{p.supplier.name}</span>
                  <Money paisa={toPaisa(p.total)} />
                </span>
                <StatusBadge status={p.state} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing ordered from suppliers for this job.</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold">PO files</h2>
          {canAttach ? (
            <>
              <input
                ref={fileInput}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                className="sr-only"
                aria-label="PO file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  attach.mutate(
                    { id: o.id, file },
                    { onSuccess: () => toast.success(`${file.name} attached`), onError: (err) => showError(err) },
                  );
                }}
              />
              <Button variant="outline" size="sm" disabled={attach.isPending} onClick={() => fileInput.current?.click()}>
                <RiAttachment2 size={18} />
                {attach.isPending ? 'Uploading…' : 'Attach file'}
              </Button>
            </>
          ) : null}
        </div>
        {o.attachments.length ? (
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
            {o.attachments.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-4 px-4 py-2 text-sm">
                <button
                  type="button"
                  className={linkClass}
                  onClick={() => {
                    customerOrdersApi.file(f.id, f.originalName).catch((err: unknown) => showError(err));
                  }}
                >
                  {f.originalName}
                </button>
                <span className="text-xs text-muted-foreground tabular-nums">{sizeOf(f.size)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No file yet. Attach the customer&apos;s PO (pdf, jpg or png, up to 10 MB).</p>
        )}
      </section>

      {editingNote ? (
        <Dialog open onOpenChange={(open) => !open && setEditingNote(false)}>
          <DialogContent className="max-w-md">
            <DialogTitle>Edit note</DialogTitle>
            <DialogDescription>Goods have been delivered or invoiced, so only the note can change.</DialogDescription>
            <Field label="Note" htmlFor="order-note-edit">
              <Textarea id="order-note-edit" value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="outline" onClick={() => setEditingNote(false)}>
                Cancel
              </Button>
              <Button
                disabled={update.isPending}
                onClick={() =>
                  update.mutate(
                    { id: o.id, input: { note } },
                    {
                      onSuccess: () => {
                        setEditingNote(false);
                        toast.success('Note saved');
                      },
                      onError: (err) => showError(err),
                    },
                  )
                }
              >
                Save note
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
