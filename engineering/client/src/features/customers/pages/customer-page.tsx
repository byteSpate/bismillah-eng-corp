import { RiEditLine, RiFilePdf2Line } from '@remixicon/react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { CUSTOMER_TYPE_LABELS } from '@shared/enums';
import { toPaisa } from '@shared/units';
import { Button, Facts, Money, PageHeader, Skeleton, StatusBadge } from '@ui';
import { showError } from '../../../lib/errors';
import { DateRangeFilter } from '../../ledger/components/date-range-filter';
import { LedgerTable, paisaOf } from '../../ledger/components/ledger-table';
import { useDateRange } from '../../ledger/use-date-range';
import { OpeningDueDialog } from '../../opening/components/opening-due-dialog';
import { useOpening } from '../../opening/queries';
import { customersApi } from '../api';
import { useCustomer, useCustomerLedger } from '../queries';

/** An Engineering customer and their ledger (FR-B7-01). Admin only. */
export function CustomerPage() {
  const id = useParams().id ?? '';
  const dates = useDateRange();
  const customer = useCustomer(id);
  const ledger = useCustomerLedger(id, dates.range);
  const c = customer.data;
  const locked = useOpening().data?.status === 'LOCKED';
  const [changing, setChanging] = useState(false);

  if (!c) return <Skeleton className="h-64 w-full" />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={c.name}
        meta={
          <>
            <span className="font-mono text-xs text-muted-foreground">{c.code}</span>
            <StatusBadge status={c.isActive ? 'ACTIVE' : 'INACTIVE'} />
          </>
        }
        actions={
          <>
            {locked ? (
              <Button variant="outline" onClick={() => setChanging(true)}>
                <RiEditLine size={18} />
                Change opening due
              </Button>
            ) : null}
            <Button
              variant="outline"
              onClick={() => {
                customersApi.statement(c.id, c.code, dates.range).catch((err: unknown) => showError(err));
              }}
            >
              <RiFilePdf2Line size={18} />
              Download statement
            </Button>
          </>
        }
      />
      <Facts
        items={[
          { label: 'Type', value: CUSTOMER_TYPE_LABELS[c.type] },
          { label: 'Phone', value: c.phone ?? '—' },
          { label: 'BIN', value: c.binNo ?? '—' },
          { label: 'Due now', value: <Money paisa={paisaOf(c.balance)} /> },
          { label: 'Opening due', value: <Money paisa={toPaisa(c.openingDue)} /> },
        ]}
      />
      <section className="flex flex-col gap-4">
        <h2 className="text-base font-semibold">Ledger</h2>
        <DateRangeFilter from={dates.raw.from} to={dates.raw.to} error={dates.error} onChange={dates.set} />
        <LedgerTable view={ledger.data} loading={ledger.isPending} balanceLabel="Due" />
      </section>
      {changing ? (
        <OpeningDueDialog party={{ kind: 'CUSTOMER', id: c.id, name: c.name, opening: c.openingDue }} onClose={() => setChanging(false)} />
      ) : null}
    </div>
  );
}
