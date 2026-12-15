import { RiCheckboxCircleLine } from '@remixicon/react';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatBizDate } from '@shared/dates';
import type { PendingItem } from '@shared/schemas/purchases';
import { Button, DataTable, EmptyState, PageHeader, linkClass, type Column } from '@ui';
import { useListParams, useSearchBox } from '../../../lib/use-list-params';
import { ReceiveDialog } from '../components/receive-dialog';
import { usePendingItems } from '../queries';

const PAGE_SIZE = 25;

/** FR-A3-03 / app-flow.md §4.2 step 5: every item still to come in, oldest purchase first. */
export function PendingPage() {
  const params = useListParams<'q'>();
  const q = params.get('q');
  const [search, setSearch] = useSearchBox(q, (value) => params.update({ q: value }));
  const list = usePendingItems({ page: params.page, limit: PAGE_SIZE, q });
  const [receiving, setReceiving] = useState<string | null>(null);

  const columns: Column<PendingItem>[] = [
    {
      key: 'purchase',
      header: 'Purchase',
      className: 'whitespace-nowrap',
      cell: (r) => (
        <Link to={`/purchases/${r.purchaseId}`} className={linkClass}>
          {r.purchaseNo}
        </Link>
      ),
    },
    { key: 'date', header: 'Date', className: 'whitespace-nowrap tabular-nums', cell: (r) => formatBizDate(r.date) },
    { key: 'supplier', header: 'Supplier', cell: (r) => r.supplier.name },
    {
      key: 'product',
      header: 'Product',
      cell: (r) => (
        <span className="flex flex-col">
          <span className="font-semibold">{r.product.name}</span>
          <span className="font-mono text-xs text-muted-foreground">{r.product.code}</span>
        </span>
      ),
    },
    { key: 'ordered', header: 'Ordered', align: 'right', className: 'tabular-nums', cell: (r) => `${r.orderedQty} ${r.product.unit.shortName}` },
    { key: 'received', header: 'Received', align: 'right', className: 'tabular-nums', cell: (r) => r.receivedQty },
    { key: 'remaining', header: 'Still to come', align: 'right', className: 'tabular-nums font-semibold', cell: (r) => r.remainingQty },
    {
      key: 'actions',
      header: '',
      className: 'w-28',
      cell: (r) => (
        <Button variant="outline" size="sm" onClick={() => setReceiving(r.purchaseId)}>
          Receive
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Pending products" description="Bought but not here yet. Receive them as they arrive; stock goes up on save." />
      <DataTable
        columns={columns}
        rows={list.data?.rows ?? []}
        rowKey={(r) => r.itemId}
        loading={list.isPending}
        search={{ value: search, onChange: setSearch, placeholder: 'Search purchase number' }}
        pagination={list.data ? { ...list.data.meta, onPageChange: (page) => params.update({ page }) } : undefined}
        empty={
          <EmptyState
            icon={<RiCheckboxCircleLine size={32} />}
            title={q ? 'No pending items match' : 'Nothing pending'}
            message={q ? 'Try another purchase number.' : 'Every purchase has come in.'}
          />
        }
      />
      {receiving ? <ReceiveDialog purchaseId={receiving} onClose={() => setReceiving(null)} /> : null}
    </>
  );
}
