import { formatBizDate } from '@shared/dates';
import type { ChallanView } from '@shared/schemas/challans';
import { PdfKit } from '../../lib/pdf/document';
import * as settings from '../settings/settings.service';

/**
 * Delivery challan (FR-B1-08, trd.md §6.4 `/challans/:id/pdf`): what was delivered, for the customer
 * to sign. No prices or costs: the invoice carries the money.
 */
export async function challanPdf(c: ChallanView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({ title: c.status === 'VOIDED' ? 'Delivery challan (VOIDED)' : 'Delivery challan', number: c.challanNo, date: c.date, ...letterhead });
  pdf.facts([
    ['Customer', `${c.customer.name} (${c.customer.code})`],
    ['Order', `${c.order.orderNo}${c.order.customerPoNo ? `, PO ${c.order.customerPoNo}` : ''}`],
    ['Job', c.order.title],
    ['Date', formatBizDate(c.date)],
    ...(c.deliveryAddress ? [['Deliver to', c.deliveryAddress] as [string, string]] : []),
    ...(c.vehicleNo ? [['Vehicle', c.vehicleNo] as [string, string]] : []),
    ['Received by', c.receivedByName ?? '______________________'],
    ['Signature', '______________________'],
  ]);
  pdf.table(
    [
      { header: 'Item', width: 6 },
      { header: 'Code', width: 2 },
      { header: 'Qty', width: 2, align: 'right' },
    ],
    c.lines.map((l) => [l.description, l.product.code, `${l.qty} ${l.unitLabel}`]),
  );
  return pdf.finish();
}
