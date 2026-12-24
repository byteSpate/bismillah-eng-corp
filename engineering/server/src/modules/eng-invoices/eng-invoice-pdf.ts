import { formatBizDate } from '@shared/dates';
import type { EngInvoiceView } from '@shared/schemas/eng-invoices';
import { toPaisa } from '@shared/units';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';

const money = (d: string): string => pdfMoney(toPaisa(d));

/** Engineering invoice (FR-B1-05, FR-B1-08): lines, discount, VAT and total, with what is paid and due. */
export async function engInvoicePdf(inv: EngInvoiceView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({ title: inv.status === 'VOIDED' ? 'Invoice (VOIDED)' : 'Invoice', number: inv.invoiceNo, date: inv.date, ...letterhead });
  pdf.facts([
    ['Customer', `${inv.customer.name} (${inv.customer.code})`],
    ['Order', `${inv.order.orderNo}${inv.order.customerPoNo ? `, PO ${inv.order.customerPoNo}` : ''}`],
    ['Job', inv.order.title],
    ...(inv.challans.length ? [['Challans', inv.challans.map((c) => c.challanNo).join(', ')] as [string, string]] : []),
    ...(inv.dueDate ? [['Due by', formatBizDate(inv.dueDate)] as [string, string]] : []),
    ...(inv.note ? [['Note', inv.note] as [string, string]] : []),
  ]);
  pdf.table(
    [
      { header: 'Item', width: 6 },
      { header: 'Qty', width: 2, align: 'right' },
      { header: 'Rate', width: 2, align: 'right' },
      { header: 'Amount', width: 2, align: 'right' },
    ],
    inv.lines.map((l) => [l.challan ? `${l.description} (${l.challan.challanNo})` : l.description, `${l.qty} ${l.unitLabel}`, money(l.rate), money(l.amount)]),
  );
  pdf.totals(
    [
      { label: 'Subtotal', value: money(inv.subtotal) },
      ...(inv.discount === '0.00' ? [] : [{ label: 'Discount', value: `-${money(inv.discount)}` }]),
      { label: `VAT ${inv.vatRate}%`, value: money(inv.vatAmount) },
      { label: 'Total', value: money(inv.total), strong: true },
      { label: 'Paid', value: money(inv.paidAmount) },
      { label: 'Due', value: money(inv.due), strong: true },
    ],
    toPaisa(inv.total),
  );
  return pdf.finish();
}
