import { RiHistoryLine } from '@remixicon/react';
import { useParams } from 'react-router';
import { formatBizDate } from '@shared/dates';
import { STOCK_MOVEMENT_LABELS, STOCK_MOVEMENT_TYPES, type StockMovementType } from '@shared/enums';
import type { MovementView } from '@shared/schemas/stock';
import { divRoundHalfUp } from '@shared/calc';
import { COST_PER_PAISA, toCost, toMilli, toPaisa } from '@shared/units';
import { Badge, DataTable, EmptyState, Facts, Money, PageHeader, Select, Skeleton, StatusBadge, formatQty, type Column, type SelectOption } from '@ui';
import { useListParams } from '../../../lib/use-list-params';
import { DateRangeFilter } from '../../ledger/components/date-range-filter';
import { useDateRange } from '../../ledger/use-date-range';
import { useMovements, useProduct } from '../queries';

const PAGE_SIZE = 25;
const TYPE_OPTIONS: SelectOption<StockMovementType | 'ALL'>[] = [
  { value: 'ALL', label: 'All movements' },
  ...STOCK_MOVEMENT_TYPES.map((t) => ({ value: t, label: STOCK_MOVEMENT_LABELS[t] })),
];
/** Cost (paisa × 100) per unit, shown to the paisa (half-up, as everywhere). */
const costPaisa = (cost: string) => divRoundHalfUp(BigInt(toCost(cost)), BigInt(COST_PER_PAISA));

/** A product and its stock history (FR-A7-02). Admin and Manager: it shows cost. */
export function ProductPage() {
  const id = useParams().id ?? '';
  const params = useListParams<'type' | 'from' | 'to'>();
  const type = STOCK_MOVEMENT_TYPES.find((t) => t === params.get('type'));
  const dates = useDateRange();
  const product = useProduct(id);
  const list = useMovements(id, { page: params.page, limit: PAGE_SIZE, type, from: dates.range.from, to: dates.range.to });
  const p = product.data;

  const unit = p?.unit.shortName ?? '';
  const columns: Column<MovementView>[] = [
    { key: 'date', header: 'Date', className: 'whitespace-nowrap', cell: (m) => formatBizDate(m.date) },
    {
      key: 'type',
      header: 'Movement',
      cell: (m) => (
        <span className="flex items-center gap-2">
          {STOCK_MOVEMENT_LABELS[m.type]}
          {m.bucket === 'DAMAGED' ? <Badge tone="warning">Damaged</Badge> : null}
        </span>
      ),
    },
    { key: 'ref', header: 'Document', cell: (m) => <span className="font-mono text-xs">{m.ref.no}</span> },
    {
      key: 'note',
      header: 'Note',
      cell: (m) => (
        <span className="flex flex-col">
          {m.note ? <span>{m.note}</span> : null}
          {m.by ? <span className="text-xs text-muted-foreground">by {m.by}</span> : null}
        </span>
      ),
    },
    {
      key: 'qty',
      header: 'Quantity',
      align: 'right',
      cell: (m) => (
        <span className={m.qty.startsWith('-') ? 'tabular-nums text-danger' : 'tabular-nums text-success'}>
          {m.qty.startsWith('-') ? '−' : '+'}
          {formatQty(toMilli(m.qty.slice(1)))} {unit}
        </span>
      ),
    },
    { key: 'cost', header: 'Unit cost', align: 'right', cell: (m) => <Money paisa={costPaisa(m.unitCost)} /> },
    {
      key: 'after',
      header: 'Balance',
      align: 'right',
      cell: (m) => (
        <span className="tabular-nums">
          {formatQty(toMilli(m.balanceAfter))} {unit}
        </span>
      ),
    },
  ];

  if (!p) return <Skeleton className="h-64 w-full" />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={p.name}
        meta={
          <>
            <span className="font-mono text-xs text-muted-foreground">{p.code}</span>
            <StatusBadge status={p.isActive ? 'ACTIVE' : 'INACTIVE'} />
          </>
        }
        description={p.category.name}
      />
      <Facts
        items={[
          { label: 'In stock', value: `${formatQty(toMilli(p.stockQty))} ${unit}` },
          { label: 'Damaged', value: `${formatQty(toMilli(p.damagedQty))} ${unit}` },
          { label: 'Average cost', value: p.avgCost === null ? '—' : <Money paisa={costPaisa(p.avgCost)} /> },
          { label: 'Shop price', value: <Money paisa={toPaisa(p.shopPrice)} /> },
        ]}
      />
      <section className="flex flex-col gap-4">
        <h2 className="text-base font-semibold">Stock history</h2>
        <div className="flex flex-wrap items-end gap-2">
          <Select
            aria-label="Filter by movement"
            className="w-48"
            value={type ?? 'ALL'}
            options={TYPE_OPTIONS}
            onValueChange={(value) => params.update({ type: value === 'ALL' ? undefined : value })}
          />
          <DateRangeFilter from={dates.raw.from} to={dates.raw.to} error={dates.error} onChange={dates.set} />
        </div>
        <DataTable
          columns={columns}
          rows={list.data?.rows ?? []}
          rowKey={(m) => m.id}
          loading={list.isPending}
          pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
          empty={
            <EmptyState
              icon={<RiHistoryLine size={32} />}
              title="No movements"
              message="Opening stock, purchases, sales and adjustments show here once they are recorded."
            />
          }
        />
      </section>
    </div>
  );
}
