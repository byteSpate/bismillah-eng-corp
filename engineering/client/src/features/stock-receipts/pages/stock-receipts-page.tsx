import { RiAddLine, RiInboxLine } from '@remixicon/react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import type { StockReceiptListItem } from '@shared/schemas/stock-receipts';
import { toPaisa } from '@shared/units';
import { DataTable, EmptyState, Money, PageHeader, StatusBadge, buttonVariants, linkClass, type Column } from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { useStockReceipts } from '../queries';

const PAGE_SIZE = 25;

const COLUMNS: Column<StockReceiptListItem>[] = [
  {
    key: 'no',
    header: 'Receipt',
    className: 'whitespace-nowrap',
    cell: (r) => (
      <Link to={`/stock/receipts/${r.id}`} className={linkClass}>
        {r.receiptNo}
      </Link>
    ),
  },
  { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (r) => formatBizDate(r.date) },
  { key: 'lines', header: 'Products', align: 'right', cell: (r) => <span className="tabular-nums">{r.lineCount}</span> },
  { key: 'value', header: 'Value', align: 'right', cell: (r) => <Money paisa={toPaisa(r.value)} /> },
  { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
  { key: 'by', header: 'By', cell: (r) => r.createdBy ?? '—' },
];

/** Stock receipts, newest first (FR-B8-03). Admin only. */
export function StockReceiptsPage() {
  const params = useListParams<'q'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const list = useStockReceipts({ page: params.page, limit: PAGE_SIZE, q });
  const newReceipt = (
    <Link to="/stock/receipts/new" className={buttonVariants()}>
      <RiAddLine size={18} />
      New receipt
    </Link>
  );

  return (
    <>
      <PageHeader title="Stock receipts" description="Goods that came into Engineering stock, with what they cost." actions={newReceipt} />
      <DataTable
        columns={COLUMNS}
        rows={list.data?.rows ?? []}
        rowKey={(r) => r.id}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search receipt number' }}
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiInboxLine size={32} />}
            title={q ? 'No receipts match' : 'No stock receipts yet'}
            message={q ? 'Try another number.' : 'Record goods when they arrive, with quantity and unit cost.'}
            action={q ? undefined : newReceipt}
          />
        }
      />
    </>
  );
}
