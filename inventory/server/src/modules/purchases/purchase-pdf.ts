import { formatBizDate } from '@shared/dates';
import { PAYMENT_METHOD_LABELS } from '@shared/enums';
import type { PurchaseView } from '@shared/schemas/purchases';
import { toPaisa } from '@shared/units';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';

const money = (d: string): string => pdfMoney(toPaisa(d));
const STATUS_TEXT = { DUE: 'Due', PARTIAL: 'Part-paid', PAID: 'Paid' } as const;
const RECEIVE_TEXT = { PENDING: 'Pending', PARTIAL: 'Partly received', RECEIVED: 'Received' } as const;

/** Purchase PDF (trd.md §6.4 `/purchases/:id/pdf`): supplier, items, totals, payments. */
export async function purchasePdf(p: PurchaseView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({ title: p.status === 'VOIDED' ? 'Purchase (VOIDED)' : 'Purchase', number: p.purchaseNo, date: p.date, ...letterhead });
  pdf.facts([
    ['Supplier', `${p.supplier.name} (${p.supplier.code})`],
    ...(p.supplierInvoiceNo ? [['Supplier invoice', p.supplierInvoiceNo] as [string, string]] : []),
    ['Goods', RECEIVE_TEXT[p.receiveStatus]],
    ['Payment', STATUS_TEXT[p.paymentStatus]],
    ...(p.void ? [['Voided', `${p.void.reason} (${p.void.by})`] as [string, string]] : []),
    ...(p.note ? [['Note', p.note] as [string, string]] : []),
  ]);
  pdf.table(
    [
      { header: 'Code', width: 2 },
      { header: 'Product', width: 5 },
      { header: 'Qty', width: 2, align: 'right' },
      { header: 'Unit cost', width: 2, align: 'right' },
      { header: 'Discount', width: 2, align: 'right' },
      { header: 'Amount', width: 2, align: 'right' },
    ],
    p.items.map((i) => [
      i.product.code,
      i.product.name,
      `${i.orderedQty} ${i.product.unit.shortName}`,
      money(i.unitCost),
      i.discount === '0.00' ? '' : money(i.discount),
      money(i.lineTotal),
    ]),
  );
  pdf.totals(
    [
      { label: 'Subtotal', value: money(p.subtotal) },
      ...(p.discount === '0.00' ? [] : [{ label: 'Discount', value: `-${money(p.discount)}` }]),
      ...(p.vatAmount === '0.00' ? [] : [{ label: 'VAT', value: money(p.vatAmount) }]),
      ...(p.otherCharges === '0.00' ? [] : [{ label: 'Other charges', value: money(p.otherCharges) }]),
      { label: 'Total', value: money(p.total), strong: true },
      { label: 'Paid', value: money(p.paidAmount) },
      { label: 'Due', value: money(p.due), strong: true },
    ],
    toPaisa(p.total),
  );
  if (p.payments.length) {
    pdf.doc.moveDown(1);
    pdf.table(
      [
        { header: 'Payment', width: 3 },
        { header: 'Date', width: 2 },
        { header: 'Method', width: 2 },
        { header: 'Amount', width: 2, align: 'right' },
      ],
      p.payments.map((pay) => [pay.paymentNo, formatBizDate(pay.date), PAYMENT_METHOD_LABELS[pay.method], money(pay.amount)]),
    );
  }
  return pdf.finish();
}
