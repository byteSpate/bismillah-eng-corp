import { formatBizDate } from '@shared/dates';
import type { VendorOrderView } from '@shared/schemas/vendor-orders';
import { toPaisa } from '@shared/units';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';

const money = (d: string): string => pdfMoney(toPaisa(d));
const TITLE: Partial<Record<VendorOrderView['state'], string>> = { DRAFT: 'Purchase order (DRAFT)', CANCELLED: 'Purchase order (CANCELLED)' };

/** PO issued, to send to the supplier (FR-B2-04): lines, VAT, total and terms. */
export async function vendorOrderPdf(po: VendorOrderView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({ title: TITLE[po.state] ?? 'Purchase order', number: po.poNo, date: po.date, ...letterhead });
  pdf.facts([
    ['To', `${po.supplier.name} (${po.supplier.code})`],
    ...(po.order ? [['For job', `${po.order.orderNo}, ${po.order.title}`] as [string, string]] : []),
    ...(po.expectedDate ? [['Needed by', formatBizDate(po.expectedDate)] as [string, string]] : []),
    ...(po.terms ? [['Terms', po.terms] as [string, string]] : []),
  ]);
  pdf.table(
    [
      { header: 'Item', width: 6 },
      { header: 'Qty', width: 2, align: 'right' },
      { header: 'Rate', width: 2, align: 'right' },
      { header: 'Amount', width: 2, align: 'right' },
    ],
    po.lines.map((l) => [l.product ? `${l.description} (${l.product.code})` : l.description, `${l.qty} ${l.unitLabel}`, money(l.rate), money(l.amount)]),
  );
  pdf.totals(
    [
      { label: 'Subtotal', value: money(po.subtotal) },
      { label: 'VAT', value: money(po.vatAmount) },
      { label: 'Total', value: money(po.total), strong: true },
    ],
    toPaisa(po.total),
  );
  return pdf.finish();
}
