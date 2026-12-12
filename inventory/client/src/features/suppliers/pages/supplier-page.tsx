import { RiEditLine, RiWallet3Line } from '@remixicon/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { toPaisa } from '@shared/units';
import { Button, Facts, Money, PageHeader, Skeleton, StatusBadge, buttonVariants } from '@ui';
import { useAuth } from '../../auth/auth-provider';
import { DateRangeFilter } from '../../ledger/components/date-range-filter';
import { LedgerTable, paisaOf } from '../../ledger/components/ledger-table';
import { useDateRange } from '../../ledger/use-date-range';
import { OpeningDueDialog } from '../../opening/components/opening-due-dialog';
import { useOpening } from '../../opening/queries';
import { useSupplier, useSupplierLedger } from '../queries';

/** A supplier and their ledger (FR-A3-05). Admin changes the opening payable here after lock (FR-A2-03). */
export function SupplierPage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const dates = useDateRange();
  const supplier = useSupplier(id);
  const ledger = useSupplierLedger(id, dates.range);
  const s = supplier.data;
  const admin = can('opening.manage');
  const locked = useOpening(admin).data?.status === 'LOCKED';
  const [changing, setChanging] = useState(false);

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
        actions={
          <>
            {admin && locked ? (
              <Button variant="outline" onClick={() => setChanging(true)}>
                <RiEditLine size={18} />
                Change opening payable
              </Button>
            ) : null}
            {can('payments.out') ? (
              <Link to={`/purchases/payments/new?supplierId=${s.id}`} className={buttonVariants()}>
                <RiWallet3Line size={18} />
                Pay supplier
              </Link>
            ) : null}
          </>
        }
      />
      <Facts
        items={[
          { label: 'Phone', value: s.phone ?? '—' },
          { label: 'Email', value: s.email ?? '—' },
          { label: 'Address', value: s.address ?? '—' },
          { label: 'We owe now', value: <Money paisa={paisaOf(s.balance)} /> },
          ...(admin ? [{ label: 'Opening payable', value: <Money paisa={toPaisa(s.openingPayable)} /> }] : []),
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
