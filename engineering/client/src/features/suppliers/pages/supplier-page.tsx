import { RiEditLine } from '@remixicon/react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { toPaisa } from '@shared/units';
import { Badge, Button, Facts, Money, PageHeader, Skeleton, StatusBadge } from '@ui';
import { DateRangeFilter } from '../../ledger/components/date-range-filter';
import { LedgerTable, paisaOf } from '../../ledger/components/ledger-table';
import { useDateRange } from '../../ledger/use-date-range';
import { OpeningDueDialog } from '../../opening/components/opening-due-dialog';
import { useOpening } from '../../opening/queries';
import { useSupplier, useSupplierLedger } from '../queries';

/** An Engineering supplier or subcontractor and their ledger (FR-B7-01). The opening payable changes here after lock (FR-B8-02). */
export function SupplierPage() {
  const id = useParams().id ?? '';
  const dates = useDateRange();
  const supplier = useSupplier(id);
  const ledger = useSupplierLedger(id, dates.range);
  const s = supplier.data;
  const locked = useOpening().data?.status === 'LOCKED';
  const [changing, setChanging] = useState(false);

  if (!s) return <Skeleton className="h-64 w-full" />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={s.name}
        meta={
          <>
            <span className="font-mono text-xs text-muted-foreground">{s.code}</span>
            {s.isSubcontractor ? <Badge tone="info">Subcontractor</Badge> : null}
            <StatusBadge status={s.isActive ? 'ACTIVE' : 'INACTIVE'} />
          </>
        }
        actions={
          locked ? (
            <Button variant="outline" onClick={() => setChanging(true)}>
              <RiEditLine size={18} />
              Change opening payable
            </Button>
          ) : null
        }
      />
      <Facts
        items={[
          { label: 'Phone', value: s.phone ?? '—' },
          { label: 'Email', value: s.email ?? '—' },
          { label: 'Address', value: s.address ?? '—' },
          { label: 'We owe now', value: <Money paisa={paisaOf(s.balance)} /> },
          { label: 'Opening payable', value: <Money paisa={toPaisa(s.openingPayable)} /> },
        ]}
      />
      <section className="flex flex-col gap-4">
        <h2 className="text-base font-semibold">Ledger</h2>
        <DateRangeFilter from={dates.raw.from} to={dates.raw.to} error={dates.error} onChange={dates.set} />
        <LedgerTable view={ledger.data} loading={ledger.isPending} balanceLabel="We owe" />
      </section>
      {changing ? (
        <OpeningDueDialog party={{ kind: 'SUPPLIER', id: s.id, name: s.name, opening: s.openingPayable }} onClose={() => setChanging(false)} />
      ) : null}
    </div>
  );
}
