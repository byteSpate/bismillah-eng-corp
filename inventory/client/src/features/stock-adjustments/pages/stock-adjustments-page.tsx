import { RiAddLine, RiScales3Line } from '@remixicon/react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import type { StockAdjustmentListItem } from '@shared/schemas/adjustments';
import { DataTable, EmptyState, PageHeader, buttonVariants, linkClass, type Column } from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useStockAdjustments } from '../queries';

const PAGE_SIZE = 25;

const COLUMNS: Column<StockAdjustmentListItem>[] = [
  {
    key: 'no',
    header: 'Adjustment',
    className: 'whitespace-nowrap',
    cell: (a) => (
      <Link to={`/stock/adjust/${a.id}`} className={linkClass}>
        {a.adjNo}
      </Link>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (a) => formatBizDate(a.date) },
  { key: 'reason', header: 'Reason', cell: (a) => a.reason },
  { key: 'counted', header: 'Counted', align: 'right', cell: (a) => <span className="tabular-nums">{a.lineCount}</span> },
  { key: 'changed', header: 'Changed', align: 'right', cell: (a) => <span className="tabular-nums">{a.changedCount}</span> },
  { key: 'by', header: 'By', cell: (a) => a.createdBy ?? '—' },
];

/** Stock adjustments after a physical count, newest first (FR-A7-03). Admin only. */
export function StockAdjustmentsPage() {
  const params = useListParams<'q'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const list = useStockAdjustments({ page: params.page, limit: PAGE_SIZE, q });
  const newCount = (
    <Link to="/stock/adjust/new" className={buttonVariants()}>
      <RiAddLine size={18} />
      New count
    </Link>
  );

  return (
    <>
      <PageHeader title="Stock adjustments" description="After a physical count, set stock to what is really on the shelf. A reason is required." actions={newCount} />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(a) => a.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search adjustment number' }}
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiScales3Line size={32} />}
            title={q ? 'No adjustments match' : 'No stock adjustments yet'}
            message={q ? 'Try another number.' : 'Count the stock, then record what you found.'}
            action={q ? undefined : newCount}
          />
        }
      />
    </>
  );
}
