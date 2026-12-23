import type { StockReceiptView } from '@shared/schemas/stock-receipts';
import { COST_PER_PAISA, toCost, toPaisa } from '@shared/units';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';

const money = (d: string): string => pdfMoney(toPaisa(d));
/** Unit cost has 4 decimals; the slip shows it rounded to paisa. */
const cost = (d: string): string => pdfMoney(Math.round(toCost(d) / COST_PER_PAISA));

/** Stock receipt slip (trd.md §6.4 `/stock-receipts/:id/pdf`): what came in, at what cost. */
export async function stockReceiptPdf(r: StockReceiptView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({ title: r.status === 'VOIDED' ? 'Stock receipt (VOIDED)' : 'Stock receipt', number: r.receiptNo, date: r.date, ...letterhead });
  pdf.facts([
    ...(r.createdBy ? [['Received by', r.createdBy] as [string, string]] : []),
    ...(r.note ? [['Note', r.note] as [string, string]] : []),
    ...(r.void ? [['Voided', `${r.void.reason} (${r.void.by})`] as [string, string]] : []),
  ]);
  pdf.table(
    [
      { header: 'Product', width: 2 },
      { header: 'Name', width: 5 },
      { header: 'Qty', width: 2, align: 'right' },
      { header: 'Unit cost', width: 2, align: 'right' },
      { header: 'Value', width: 2, align: 'right' },
    ],
    r.lines.map((l) => [l.product.code, l.product.name, `${l.qty} ${l.product.unit.shortName}`, cost(l.unitCost), money(l.value)]),
  );
  pdf.totals([{ label: 'Total value', value: money(r.value), strong: true }], toPaisa(r.value));
  return pdf.finish();
}
