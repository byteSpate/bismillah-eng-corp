import { formatBizDate } from '@shared/dates';
import { PAYMENT_METHOD_LABELS } from '@shared/enums';
import type { SaleView } from '@shared/schemas/sales';
import { toPaisa } from '@shared/units';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';

const money = (d: string): string => pdfMoney(toPaisa(d));
const STATUS_TEXT = { DUE: 'Due', PARTIAL: 'Part-paid', PAID: 'Paid' } as const;

/** Sale invoice (FR-A4-07, trd.md §6.4 `/sales/:id/pdf`): A4 with logo, items, totals, money received. */
export async function salePdf(s: SaleView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({ title: s.status === 'VOIDED' ? 'Sale invoice (VOIDED)' : 'Sale invoice', number: s.saleNo, date: s.date, ...letterhead });
  const walkIn = [s.walkIn.name, s.walkIn.phone].filter((v) => v).join(', ');
  pdf.facts([
    ['Customer', s.customer ? `${s.customer.name} (${s.customer.code})${s.customer.phone ? `, ${s.customer.phone}` : ''}` : walkIn ? `Walk-in: ${walkIn}` : 'Walk-in'],
    ['Payment', STATUS_TEXT[s.paymentStatus]],
    ...(s.createdBy ? [['Served by', s.createdBy] as [string, string]] : []),
    ...(s.void ? [['Voided', `${s.void.reason} (${s.void.by})`] as [string, string]] : []),
    ...(s.note ? [['Note', s.note] as [string, string]] : []),
  ]);
  pdf.table(
    [
      { header: 'Code', width: 2 },
      { header: 'Product', width: 5 },
      { header: 'Qty', width: 2, align: 'right' },
      { header: 'Price', width: 2, align: 'right' },
      { header: 'Discount', width: 2, align: 'right' },
      { header: 'Amount', width: 2, align: 'right' },
    ],
    s.items.map((i) => [
      i.product.code,
      i.product.name,
      `${i.qty} ${i.product.unit.shortName}`,
      money(i.unitPrice),
      i.discount === '0.00' ? '' : money(i.discount),
      money(i.lineTotal),
    ]),
  );
  pdf.totals(
    [
      { label: 'Subtotal', value: money(s.subtotal) },
      ...(s.discount === '0.00' ? [] : [{ label: 'Discount', value: `-${money(s.discount)}` }]),
      ...(s.vatAmount === '0.00' ? [] : [{ label: `VAT ${s.vatRate}%`, value: money(s.vatAmount) }]),
      ...(s.extraCharges === '0.00' ? [] : [{ label: 'Extra charges', value: money(s.extraCharges) }]),
      { label: 'Total', value: money(s.total), strong: true },
      { label: 'Paid', value: money(s.paidAmount) },
      { label: 'Due', value: money(s.due), strong: true },
    ],
    toPaisa(s.total),
  );
  const received = s.payments.filter((p) => p.status === 'ACTIVE');
  if (received.length) {
    pdf.doc.moveDown(1);
    pdf.table(
      [
        { header: 'Money receipt', width: 3 },
        { header: 'Date', width: 2 },
        { header: 'Method', width: 2 },
        { header: 'Reference', width: 3 },
        { header: 'Amount', width: 2, align: 'right' },
      ],
      received.map((p) => [p.paymentNo, formatBizDate(p.date), PAYMENT_METHOD_LABELS[p.method], p.reference ?? '', money(p.amount)]),
    );
  }
  return pdf.finish();
}
