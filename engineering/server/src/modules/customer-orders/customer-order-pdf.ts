import { formatBizDate } from '@shared/dates';
import { ORDER_KIND_LABELS, ORDER_STATE_LABELS } from '@shared/enums';
import type { CustomerOrderView } from '@shared/schemas/customer-orders';
import { toPaisa } from '@shared/units';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';

const money = (d: string): string => pdfMoney(toPaisa(d));

/** PO summary (FR-B1-08, trd.md §6.4 `/customer-orders/:id/pdf`): the lines with delivered and remaining. */
export async function customerOrderPdf(o: CustomerOrderView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({ title: `${ORDER_KIND_LABELS[o.kind]} summary`, number: o.orderNo, date: o.createdAt.slice(0, 10), ...letterhead });
  pdf.facts([
    ['Customer', `${o.customer.name} (${o.customer.code})`],
    ...(o.customerPoNo ? [['Customer PO', `${o.customerPoNo}${o.poDate ? `, ${formatBizDate(o.poDate)}` : ''}`] as [string, string]] : []),
    ['Job', o.title],
    ...(o.siteAddress ? [['Site', o.siteAddress] as [string, string]] : []),
    ...(o.deliveryDate ? [['Delivery by', formatBizDate(o.deliveryDate)] as [string, string]] : []),
    ['Status', ORDER_STATE_LABELS[o.state]],
    ...(o.note ? [['Note', o.note] as [string, string]] : []),
  ]);
  pdf.table(
    [
      { header: 'Item', width: 5 },
      { header: 'Qty', width: 2, align: 'right' },
      { header: 'Rate', width: 2, align: 'right' },
      { header: 'Amount', width: 2, align: 'right' },
      { header: 'Delivered', width: 2, align: 'right' },
      { header: 'Remaining', width: 2, align: 'right' },
    ],
    o.lines.map((l) => [
      l.product ? `${l.description} (${l.product.code})` : l.description,
      `${l.qty} ${l.unitLabel}`,
      money(l.rate),
      money(l.amount),
      l.lineType === 'GOODS' ? l.deliveredQty : '—',
      l.lineType === 'GOODS' ? l.remainingQty : '—',
    ]),
  );
  pdf.totals([{ label: 'Order total (before VAT)', value: money(o.subtotal), strong: true }], toPaisa(o.subtotal));
  return pdf.finish();
}
