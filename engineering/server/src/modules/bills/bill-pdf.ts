import { formatBizDate } from '@shared/dates';
import type { BillView } from '@shared/schemas/bills';
import { toPaisa } from '@shared/units';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';

const money = (d: string): string => pdfMoney(toPaisa(d));

/** Supplier bill as we recorded it (FR-B2-04): lines, VAT, total, paid and due. */
export async function billPdf(bill: BillView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({ title: bill.status === 'VOIDED' ? 'Supplier bill (VOIDED)' : 'Supplier bill', number: bill.billNo, date: bill.date, ...letterhead });
  pdf.facts([
    ['Supplier', `${bill.supplier.name} (${bill.supplier.code})`],
    ...(bill.supplierBillNo ? [["Supplier's bill no.", bill.supplierBillNo] as [string, string]] : []),
    ...(bill.vendorOrder ? [['PO issued', bill.vendorOrder.poNo] as [string, string]] : []),
    ...(bill.order ? [['For job', `${bill.order.orderNo}, ${bill.order.title}`] as [string, string]] : []),
    ...(bill.dueDate ? [['Due by', formatBizDate(bill.dueDate)] as [string, string]] : []),
  ]);
  pdf.table(
    [
      { header: 'Item', width: 6 },
      { header: 'Qty', width: 2, align: 'right' },
      { header: 'Rate', width: 2, align: 'right' },
      { header: 'Amount', width: 2, align: 'right' },
    ],
    bill.lines.map((l) => [l.description, l.qty, money(l.rate), money(l.amount)]),
  );
  pdf.totals(
    [
      { label: 'Subtotal', value: money(bill.subtotal) },
      { label: 'VAT', value: money(bill.vatAmount) },
      { label: 'Total', value: money(bill.total), strong: true },
      { label: 'Paid', value: money(bill.paidAmount) },
      { label: 'Due', value: money(bill.due), strong: true },
    ],
    toPaisa(bill.total),
  );
  return pdf.finish();
}
