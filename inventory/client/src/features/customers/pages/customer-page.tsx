import { RiEditLine, RiFilePdf2Line, RiHandCoinLine } from '@remixicon/react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { CUSTOMER_TYPE_LABELS } from '@shared/enums';
import { toPaisa } from '@shared/units';
import { Button, Facts, Money, PageHeader, Skeleton, StatusBadge, buttonVariants } from '@ui';
import { showError } from '../../../lib/errors';
import { useAuth } from '../../auth/auth-provider';
import { DateRangeFilter } from '../../ledger/components/date-range-filter';
import { LedgerTable, paisaOf } from '../../ledger/components/ledger-table';
import { useDateRange } from '../../ledger/use-date-range';
import { OpeningDueDialog } from '../../opening/components/opening-due-dialog';
import { useOpening } from '../../opening/queries';
import { customersApi } from '../api';
import { useCustomer, useCustomerLedger } from '../queries';

/** A customer and their ledger (FR-A4-08); receive a payment from them (FR-A4-06). */
export function CustomerPage() {
  const id = useParams().id ?? '';
  const { can } = useAuth();
  const dates = useDateRange();
  const customer = useCustomer(id);
  const ledger = useCustomerLedger(id, dates.range);
  const c = customer.data;
  const admin = can('opening.manage');
  const locked = useOpening(admin).data?.status === 'LOCKED';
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
            {admin && locked ? (
              <Button variant="outline" onClick={() => setChanging(true)}>
                <RiEditLine size={18} />
                Change opening due
              </Button>
            ) : null}
            {can('customers.manage') ? (
              <Button
                variant="outline"
                onClick={() => {
                  customersApi.statement(c.id, c.code, dates.range).catch((err: unknown) => showError(err));
                }}
              >
                <RiFilePdf2Line size={18} />
                Download statement
              </Button>
            ) : null}
            {can('payments.in') ? (
              <Link to={`/customers/receipts/new?customerId=${c.id}`} className={buttonVariants()}>
                <RiHandCoinLine size={18} />
                Receive payment
              </Link>
            ) : null}
          </>
        }
      />
      <Facts
        items={[
          { label: 'Type', value: CUSTOMER_TYPE_LABELS[c.type] },
          { label: 'Phone', value: c.phone ?? '—' },
          { label: 'Credit limit', value: c.creditLimit === null ? '—' : <Money paisa={toPaisa(c.creditLimit)} /> },
          { label: 'Due now', value: <Money paisa={paisaOf(c.balance)} /> },
          ...(admin ? [{ label: 'Opening due', value: <Money paisa={toPaisa(c.openingDue)} /> }] : []),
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
