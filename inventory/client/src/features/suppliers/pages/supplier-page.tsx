import { useParams } from 'react-router';
import { Facts, Money, PageHeader, Skeleton, StatusBadge } from '@ui';
import { DateRangeFilter } from '../../ledger/components/date-range-filter';
import { LedgerTable, paisaOf } from '../../ledger/components/ledger-table';
import { useDateRange } from '../../ledger/use-date-range';
import { useSupplier, useSupplierLedger } from '../queries';

/** A supplier and their ledger (FR-A3-05). */
export function SupplierPage() {
  const id = useParams().id ?? '';
  const dates = useDateRange();
  const supplier = useSupplier(id);
  const ledger = useSupplierLedger(id, dates.range);
  const s = supplier.data;

  if (!s) return <Skeleton className="h-64 w-full" />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={s.name}
        meta={
          <>
            <span className="font-mono text-xs text-muted-foreground">{s.code}</span>
            <StatusBadge status={s.isActive ? 'ACTIVE' : 'INACTIVE'} />
          </>
        }
      />
      <Facts
        items={[
          { label: 'Phone', value: s.phone ?? '—' },
          { label: 'Email', value: s.email ?? '—' },
          { label: 'Address', value: s.address ?? '—' },
          { label: 'We owe now', value: <Money paisa={paisaOf(s.balance)} /> },
        ]}
      />
      <section className="flex flex-col gap-4">
        <h2 className="text-base font-semibold">Ledger</h2>
        <DateRangeFilter from={dates.raw.from} to={dates.raw.to} error={dates.error} onChange={dates.set} />
        <LedgerTable view={ledger.data} loading={ledger.isPending} balanceLabel="We owe" />
      </section>
    </div>
  );
}
