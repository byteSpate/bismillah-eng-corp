import { RiCloseLine, RiFilePdf2Line } from '@remixicon/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import type { ChallanLineView } from '@shared/schemas/challans';
import { toPaisa } from '@shared/units';
import { Button, ConfirmDialog, DataTable, EmptyState, Facts, Money, PageHeader, Skeleton, StatusBadge, linkClass, toast, type Column } from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { challansApi } from '../api';
import { useChallan, useVoidChallan } from '../queries';

const COLUMNS: Column<ChallanLineView>[] = [
  {
    key: 'item',
    header: 'Item',
    cell: (l) => (
      <span className="flex flex-col">
        <Link to={`/stock/products/${l.product.id}`} className={linkClass}>
          {l.description}
        </Link>
        <span className="font-mono text-xs text-muted-foreground">{l.product.code}</span>
      </span>
    ),
  },
  { key: 'qty', header: 'Qty', align: 'right', cell: (l) => <span className="tabular-nums">{`${l.qty} ${l.unitLabel}`}</span> },
  { key: 'value', header: 'Cost', align: 'right', cell: (l) => <Money paisa={toPaisa(l.value)} /> },
];

/** One challan (FR-B1-04, FR-B1-08): print, and void (goods back to stock) unless it is invoiced. */
export function ChallanPage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const found = useChallan(id);
  const voidIt = useVoidChallan();
  const [voiding, setVoiding] = useState(false);
  const c = found.data;
  if (!c) return <Skeleton className="h-64 w-full" />;

  const canVoid = c.status === 'ACTIVE' && !c.invoiced && can('records.void');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={c.challanNo}
        meta={<StatusBadge status={c.status === 'ACTIVE' && c.invoiced ? 'INVOICED' : c.status} />}
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                challansApi.pdf(c.id, c.challanNo).catch((err: unknown) => showError(err));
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
              <Link to={`/jobs/orders/${c.order.id}`} className={linkClass}>
                {`${c.order.orderNo}, ${c.order.title}`}
              </Link>
            ),
          },
          { label: 'Customer', value: c.customer.name },
          { label: 'Date', value: formatBizDate(c.date) },
          ...(c.deliveryAddress ? [{ label: 'Deliver to', value: c.deliveryAddress }] : []),
          ...(c.receivedByName ? [{ label: 'Received by', value: c.receivedByName }] : []),
          ...(c.vehicleNo ? [{ label: 'Vehicle', value: c.vehicleNo }] : []),
          { label: 'Cost of goods', value: <Money paisa={toPaisa(c.costValue)} /> },
          { label: 'Made by', value: `${c.createdBy ?? '—'}, ${formatDateTime(c.createdAt)}` },
        ]}
      />
      {c.void ? (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          Voided by {c.void.by} on {formatDateTime(c.void.at)}: {c.void.reason}
        </p>
      ) : null}
      <DataTable columns={COLUMNS} rows={c.lines} rowKey={(l) => l.orderLineId} empty={<EmptyState title="No goods on this challan" />} />

      <ConfirmDialog
        open={voiding}
        onOpenChange={(isOpen) => !isOpen && setVoiding(false)}
        title={`Void ${c.challanNo}?`}
        description="The goods go back into Engineering stock and come off the order's delivered quantity. This can’t be undone."
        confirmLabel="Void"
        destructive
        requireReason
        pending={voidIt.isPending}
        onConfirm={(reason) =>
          voidIt.mutate(
            { id: c.id, reason },
            {
              onSuccess: () => {
                setVoiding(false);
                toast.success(`${c.challanNo} voided`);
              },
              onError: (err) => showError(err),
            },
          )
        }
      />
    </div>
  );
}
