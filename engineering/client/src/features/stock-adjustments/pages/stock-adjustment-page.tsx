import { Link, useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import type { StockAdjustmentView } from '@shared/schemas/adjustments';
import { DataTable, EmptyState, Facts, PageHeader, Skeleton, linkClass, type Column } from '@ui';
import { formatDateTime } from '../../../lib/dates';
import { useStockAdjustment } from '../queries';

type Line = StockAdjustmentView['lines'][number];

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
  { key: 'system', header: 'In stock', align: 'right', cell: (l) => <span className="tabular-nums">{`${l.systemQty} ${l.product.unit.shortName}`}</span> },
  { key: 'counted', header: 'Counted', align: 'right', cell: (l) => <span className="tabular-nums">{`${l.countedQty} ${l.product.unit.shortName}`}</span> },
  {
    key: 'diff',
    header: 'Difference',
    align: 'right',
    cell: (l) => <span className={l.diffQty.startsWith('-') ? 'tabular-nums text-danger' : l.diffQty.startsWith('+') ? 'tabular-nums text-success' : 'tabular-nums text-muted-foreground'}>{l.diffQty.replace('-', '−')}</span>,
  },
];

/** One saved count (FR-B8-04): what the system had, what was counted, the difference posted. */
export function StockAdjustmentPage() {
  const id = useParams().id ?? '';
  const adjustment = useStockAdjustment(id);
  const a = adjustment.data;
  if (!a) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={a.adjNo} description="A saved count can't be edited. If it was wrong, count again." />
      <Facts
        items={[
          { label: 'Date', value: formatBizDate(a.date) },
          { label: 'Reason', value: a.reason },
          { label: 'Products', value: `${String(a.lineCount)} counted, ${String(a.changedCount)} changed` },
          { label: 'Saved by', value: `${a.createdBy ?? '—'}, ${formatDateTime(a.createdAt)}` },
        ]}
      />
      <DataTable columns={COLUMNS} rows={a.lines} rowKey={(l) => l.product.id} empty={<EmptyState title="No products on this count" />} />
    </div>
  );
}
