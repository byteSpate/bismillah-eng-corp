import { RiFileList3Line } from '@remixicon/react';
import { formatBizDate } from '@shared/dates';
import { LEDGER_KIND_LABELS } from '@shared/enums';
import type { LedgerLineView, LedgerView } from '@shared/schemas/ledger';
import { toPaisa } from '@shared/units';
import { DataTable, EmptyState, Money, type Column } from '@ui';

/** API decimal string, possibly negative → paisa. */
export const paisaOf = (decimal: string): number => (decimal.startsWith('-') ? -toPaisa(decimal.slice(1)) : toPaisa(decimal));

const amount = (value: string) => (value === '0.00' ? null : <Money paisa={toPaisa(value)} />);

/** A party's ledger lines with the running balance (FR-A3-05, FR-A4-08). */
export function LedgerTable({
  view,
  loading,
  balanceLabel,
}: {
  view: LedgerView | undefined;
  loading: boolean;
  balanceLabel: string;
}) {
  const columns: Column<LedgerLineView>[] = [
    { key: 'date', header: 'Date', className: 'whitespace-nowrap', cell: (l) => formatBizDate(l.date) },
    { key: 'kind', header: 'Entry', cell: (l) => LEDGER_KIND_LABELS[l.kind] },
    { key: 'ref', header: 'Document', cell: (l) => <span className="font-mono text-xs">{l.ref.no}</span> },
    { key: 'debit', header: 'Debit', align: 'right', cell: (l) => amount(l.debit) },
    { key: 'credit', header: 'Credit', align: 'right', cell: (l) => amount(l.credit) },
    { key: 'balance', header: balanceLabel, align: 'right', cell: (l) => <Money paisa={paisaOf(l.balance)} /> },
  ];
  return (
    <div className="flex flex-col gap-2">
      {view?.from ? (
        <p className="text-sm text-muted-foreground">
          Brought forward from before {formatBizDate(view.from)}: <Money paisa={paisaOf(view.openingBalance)} />
        </p>
      ) : null}
      <DataTable
        columns={columns}
        rows={view?.lines ?? []}
        rowKey={(l) => l.id}
        loading={loading}
        empty={
          <EmptyState
            icon={<RiFileList3Line size={32} />}
            title="No entries"
            message="Sales, purchases, payments and opening balances show here once they are recorded."
          />
        }
      />
      {view && view.lines.length > 0 ? (
        <div className="flex flex-wrap justify-end gap-6 px-2 text-sm">
          <span>
            Debit <Money paisa={toPaisa(view.totalDebit)} />
          </span>
          <span>
            Credit <Money paisa={toPaisa(view.totalCredit)} />
          </span>
          <span className="font-semibold">
            {balanceLabel} <Money paisa={paisaOf(view.closingBalance)} />
          </span>
        </div>
      ) : null}
    </div>
  );
}
