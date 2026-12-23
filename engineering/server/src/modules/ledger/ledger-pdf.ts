import { formatBizDate, todayBizDate } from '@shared/dates';
import { LEDGER_KIND_LABELS } from '@shared/enums';
import type { LedgerView } from '@shared/schemas/ledger';
import { toPaisa } from '@shared/units';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';

/** API decimal string (may be negative) → PDF money text. */
const money = (d: string): string => pdfMoney(d.startsWith('-') ? -toPaisa(d.slice(1)) : toPaisa(d));

/** Customer statement (trd.md §6.4 `/customers/:id/ledger.pdf`): lines with the running balance. */
export async function ledgerPdf(view: LedgerView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({ title: 'Customer statement', number: view.party.code, date: todayBizDate(), ...letterhead });
  const period =
    view.from && view.to
      ? `${formatBizDate(view.from)} – ${formatBizDate(view.to)}`
      : view.from
        ? `From ${formatBizDate(view.from)}`
        : view.to
          ? `Up to ${formatBizDate(view.to)}`
          : 'All dates';
  pdf.facts([
    ['Customer', `${view.party.name} (${view.party.code})`],
    ['Period', period],
    ['Balance brought forward', money(view.openingBalance)],
  ]);
  pdf.table(
    [
      { header: 'Date', width: 2 },
      { header: 'Entry', width: 3 },
      { header: 'Document', width: 3 },
      { header: 'Debit', width: 2, align: 'right' },
      { header: 'Credit', width: 2, align: 'right' },
      { header: 'Balance', width: 2, align: 'right' },
    ],
    view.lines.map((l) => [
      formatBizDate(l.date),
      LEDGER_KIND_LABELS[l.kind],
      l.ref.no,
      l.debit === '0.00' ? '' : money(l.debit),
      l.credit === '0.00' ? '' : money(l.credit),
      money(l.balance),
    ]),
  );
  pdf.totals([
    { label: 'Total debit', value: money(view.totalDebit) },
    { label: 'Total credit', value: money(view.totalCredit) },
    { label: 'Balance due', value: money(view.closingBalance), strong: true },
  ]);
  return pdf.finish();
}
