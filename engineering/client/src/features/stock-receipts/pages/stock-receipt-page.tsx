import { RiCloseLine, RiFilePdf2Line } from '@remixicon/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { divRoundHalfUp } from '@shared/calc';
import { formatBizDate } from '@shared/dates';
import type { StockReceiptView } from '@shared/schemas/stock-receipts';
import { COST_PER_PAISA, toCost, toPaisa } from '@shared/units';
import { Button, ConfirmDialog, DataTable, EmptyState, Facts, Money, PageHeader, Skeleton, StatusBadge, linkClass, toast, type Column } from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { stockReceiptsApi } from '../api';
import { useStockReceipt, useVoidStockReceipt } from '../queries';

type Line = StockReceiptView['lines'][number];
/** Cost (paisa × 100) per unit, shown to the paisa (half-up, as everywhere). */
const costPaisa = (cost: string) => divRoundHalfUp(BigInt(toCost(cost)), BigInt(COST_PER_PAISA));

const COLUMNS: Column<Line>[] = [
  {
    key: 'product',
    header: 'Product',
    cell: (l) => (
      <span className="flex flex-col">
        <Link to={`/stock/products/${l.product.id}`} className={linkClass}>
          {l.product.name}
        </Link>
        <span className="font-mono text-xs text-muted-foreground">{l.product.code}</span>
      </span>
    ),
  },
  { key: 'qty', header: 'Qty', align: 'right', cell: (l) => <span className="tabular-nums">{`${l.qty} ${l.product.unit.shortName}`}</span> },
  { key: 'cost', header: 'Unit cost', align: 'right', cell: (l) => <Money paisa={costPaisa(l.unitCost)} /> },
  { key: 'value', header: 'Value', align: 'right', cell: (l) => <Money paisa={toPaisa(l.value)} /> },
];

/** One stock receipt (FR-B8-03): print, and Admin void (blocked once the goods have gone out). */
export function StockReceiptPage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const found = useStockReceipt(id);
  const voidIt = useVoidStockReceipt();
  const [voiding, setVoiding] = useState(false);
  const r = found.data;
  if (!r) return <Skeleton className="h-64 w-full" />;

  const active = r.status === 'ACTIVE';
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={r.receiptNo}
        meta={<StatusBadge status={r.status} />}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                stockReceiptsApi.pdf(r.id, r.receiptNo).catch((err: unknown) => showError(err));
              }}
            >
              <RiFilePdf2Line size={18} />
              Print
            </Button>
            {active && can('records.void') ? (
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
          { label: 'Date', value: formatBizDate(r.date) },
          ...(r.supplier ? [{ label: 'Supplier', value: r.supplier.name }] : []),
          ...(r.vendorOrder
            ? [
                {
                  label: 'PO issued',
                  value: (
                    <Link to={`/purchasing/orders/${r.vendorOrder.id}`} className={linkClass}>
                      {r.vendorOrder.poNo}
                    </Link>
                  ),
                },
              ]
            : []),
          { label: 'Value', value: <Money paisa={toPaisa(r.value)} /> },
          { label: 'Received by', value: `${r.createdBy ?? '—'}, ${formatDateTime(r.createdAt)}` },
          ...(r.note ? [{ label: 'Note', value: r.note }] : []),
        ]}
      />
      {r.void ? (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          Voided by {r.void.by} on {formatDateTime(r.void.at)}: {r.void.reason}
        </p>
      ) : null}
      <DataTable columns={COLUMNS} rows={r.lines} rowKey={(l) => l.product.id} empty={<EmptyState title="No products on this receipt" />} />

      <ConfirmDialog
        open={voiding}
        onOpenChange={(isOpen) => !isOpen && setVoiding(false)}
        title={`Void ${r.receiptNo}?`}
        description="The goods on this receipt go back out of stock. If some have already gone out, the void is refused: adjust instead. This can’t be undone."
        confirmLabel="Void"
        destructive
        requireReason
        pending={voidIt.isPending}
        onConfirm={(reason) =>
          voidIt.mutate(
            { id: r.id, reason },
            {
              onSuccess: () => {
                setVoiding(false);
                toast.success(`${r.receiptNo} voided`);
              },
              onError: (err) => showError(err),
            },
          )
        }
      />
    </div>
  );
}
