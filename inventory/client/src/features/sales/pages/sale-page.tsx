import { RiArrowGoBackLine, RiDownload2Line, RiForbidLine, RiHandCoinLine } from '@remixicon/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { CUSTOMER_METHOD_LABELS } from '@shared/schemas/payments';
import type { SaleView } from '@shared/schemas/sales';
import { toPaisa } from '@shared/units';
import { Badge, Button, ConfirmDialog, DataTable, Facts, Money, PageHeader, Skeleton, StatusBadge, buttonVariants, linkClass, toast, type Column } from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { salesApi } from '../api';
import { useSale, useVoidSale } from '../queries';

type Item = SaleView['items'][number];
const money = (d: string) => <Money paisa={toPaisa(d)} />;

const ITEM_COLUMNS: Column<Item>[] = [
  {
    key: 'product',
    header: 'Product',
    cell: (i) => (
      <span className="flex flex-col gap-1">
        <span className="font-semibold">{i.product.name}</span>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="font-mono">{i.product.code}</span>
          {i.priceOverridden ? <Badge tone="warning">Overridden from {i.listPrice}</Badge> : null}
        </span>
      </span>
    ),
  },
  { key: 'qty', header: 'Quantity', align: 'right', className: 'tabular-nums', cell: (i) => `${i.qty} ${i.product.unit.shortName}` },
  { key: 'price', header: 'Price', align: 'right', cell: (i) => money(i.unitPrice) },
  { key: 'discount', header: 'Discount', align: 'right', cell: (i) => (i.discount === '0.00' ? '—' : money(i.discount)) },
  { key: 'amount', header: 'Amount', align: 'right', cell: (i) => money(i.lineTotal) },
];

/** One sale (FR-A4-06/07): items, totals, money receipts; print the invoice, void (Admin). */
export function SalePage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const sale = useSale(id);
  const voidRun = useVoidSale();
  const [voiding, setVoiding] = useState(false);
  const s = sale.data;
  if (!s) return <Skeleton className="h-64 w-full" />;

  const active = s.status === 'ACTIVE';
  const walkIn = [s.walkIn.name, s.walkIn.phone].filter((v) => v).join(', ');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={s.saleNo}
        meta={<StatusBadge status={active ? s.paymentStatus : 'VOIDED'} />}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                salesApi.pdf(s.id, s.saleNo).catch((err: unknown) => showError(err));
              }}
            >
              <RiDownload2Line size={18} />
              Invoice PDF
            </Button>
            {active && can('exchanges.create') ? (
              <Link to={`/sales/exchanges/new?q=${encodeURIComponent(s.saleNo)}`} className={buttonVariants({ variant: 'outline' })}>
                <RiArrowGoBackLine size={18} />
                Return / Exchange
              </Link>
            ) : null}
            {active && s.customer && s.due !== '0.00' && can('payments.in') ? (
              <Link to={`/customers/receipts/new?customerId=${s.customer.id}&saleId=${s.id}`} className={buttonVariants()}>
                <RiHandCoinLine size={18} />
                Receive payment
              </Link>
            ) : null}
            {active && can('records.void') ? (
              <Button variant="outline" onClick={() => setVoiding(true)}>
                <RiForbidLine size={18} />
                Void
              </Button>
            ) : null}
          </>
        }
      />
      {s.void ? (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          Voided by {s.void.by} on {formatDateTime(s.void.at)}: {s.void.reason}
        </p>
      ) : null}
      <Facts
        items={[
          {
            label: 'Customer',
            value: s.customer ? (
              <Link to={`/customers/${s.customer.id}`} className={linkClass}>
                {s.customer.name}
              </Link>
            ) : (
              `Walk-in${walkIn ? `: ${walkIn}` : ''}`
            ),
          },
          { label: 'Date', value: formatBizDate(s.date) },
          { label: 'Price', value: s.priceTier === 'WHOLESALE' ? 'Wholesale' : 'Shop' },
          { label: 'Sold by', value: s.createdBy ?? '—' },
          { label: 'Total', value: money(s.total) },
          { label: 'Paid', value: money(s.paidAmount) },
          { label: 'Due', value: money(s.due) },
          ...(s.costTotal === null ? [] : [{ label: 'Cost of goods', value: money(s.costTotal) }]),
          { label: 'Note', value: s.note ?? '—' },
        ]}
      />

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Items</h2>
        <DataTable columns={ITEM_COLUMNS} rows={s.items} rowKey={(i) => i.id} empty={null} />
        <dl className="ml-auto grid w-full max-w-xs grid-cols-2 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Subtotal</dt>
          <dd className="text-right">{money(s.subtotal)}</dd>
          <dt className="text-muted-foreground">Discount</dt>
          <dd className="text-right">{money(s.discount)}</dd>
          <dt className="text-muted-foreground">VAT {s.vatRate}%</dt>
          <dd className="text-right">{money(s.vatAmount)}</dd>
          <dt className="text-muted-foreground">Extra charges</dt>
          <dd className="text-right">{money(s.extraCharges)}</dd>
          <dt className="font-semibold">Total</dt>
          <dd className="text-right font-semibold">{money(s.total)}</dd>
        </dl>
      </section>

      {s.payments.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Money receipts</h2>
          <DataTable
            columns={[
              {
                key: 'no',
                header: 'Receipt',
                className: 'whitespace-nowrap',
                cell: (p) => (
                  <Link to={`/customers/receipts/${p.id}`} className={linkClass}>
                    {p.paymentNo}
                  </Link>
                ),
              },
              { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (p) => formatBizDate(p.date) },
              { key: 'method', header: 'Method', cell: (p) => CUSTOMER_METHOD_LABELS[p.method] },
              { key: 'reference', header: 'Reference', cell: (p) => p.reference ?? '—' },
              { key: 'amount', header: 'Amount', align: 'right', cell: (p) => money(p.amount) },
              { key: 'status', header: 'Status', cell: (p) => <StatusBadge status={p.status} /> },
            ]}
            rows={s.payments}
            rowKey={(p) => p.id}
            empty={null}
          />
        </section>
      ) : null}

      <ConfirmDialog
        open={voiding}
        onOpenChange={setVoiding}
        title={`Void ${s.saleNo}?`}
        description="The goods go back into stock, the sale comes off the customer's account and its money receipts are voided: hand the money back. This can't be undone."
        confirmLabel="Void sale"
        destructive
        requireReason
        pending={voidRun.isPending}
        onConfirm={(reason) => {
          voidRun.mutate(
            { id: s.id, reason },
            {
              onSuccess: () => {
                setVoiding(false);
                toast.success(`${s.saleNo} voided`);
              },
              onError: (err) => showError(err),
            },
          );
        }}
      />
    </div>
  );
}
