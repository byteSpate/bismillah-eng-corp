import { formatBizDate } from '@shared/dates';
import { EXCHANGE_SETTLEMENT_LABELS, PAYMENT_METHOD_LABELS, RETURN_CONDITION_LABELS } from '@shared/enums';
import type { ExchangeView } from '@shared/schemas/exchanges';
import { toPaisa } from '@shared/units';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';

const money = (d: string): string => pdfMoney(toPaisa(d));
const REFUND_TEXT = { REQUESTED: 'Refund pending approval', APPROVED: 'Refund approved', REJECTED: 'Refund rejected: kept as credit' } as const;

/** Exchange slip (FR-A5-05, trd.md §6.4 `/exchanges/:id/pdf`): what came back, what went out, how it was settled. */
export async function exchangePdf(x: ExchangeView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({ title: x.status === 'VOIDED' ? 'Exchange slip (VOIDED)' : 'Exchange slip', number: x.exchangeNo, date: x.date, ...letterhead });
  const walkIn = [x.walkIn.name, x.walkIn.phone].filter((v) => v).join(', ');
  const difference = toPaisa(x.difference);
  pdf.facts([
    ['Sale', x.sale.saleNo],
    ['Customer', x.customer ? `${x.customer.name} (${x.customer.code})${x.customer.phone ? `, ${x.customer.phone}` : ''}` : walkIn ? `Walk-in: ${walkIn}` : 'Walk-in'],
    ['Settlement', x.refund ? `${REFUND_TEXT[x.refund.status]} (${x.refund.refundNo})` : EXCHANGE_SETTLEMENT_LABELS[x.settlement]],
    ...(x.createdBy ? [['Served by', x.createdBy] as [string, string]] : []),
    ...(x.reason ? [['Reason', x.reason] as [string, string]] : []),
    ...(x.void ? [['Voided', `${x.void.reason} (${x.void.by})`] as [string, string]] : []),
  ]);
  pdf.table(
    [
      { header: 'Returned', width: 2 },
      { header: 'Product', width: 5 },
      { header: 'Qty', width: 2, align: 'right' },
      { header: 'Condition', width: 3 },
      { header: 'Value', width: 2, align: 'right' },
    ],
    x.returnLines.map((l) => [
      l.product.code,
      l.product.name,
      `${l.qty} ${l.product.unit.shortName}`,
      l.damage ? `${RETURN_CONDITION_LABELS[l.condition]} (${l.damage.damageNo})` : RETURN_CONDITION_LABELS[l.condition],
      money(l.amount),
    ]),
  );
  if (x.issueLines.length) {
    pdf.doc.moveDown(1);
    pdf.table(
      [
        { header: 'Given', width: 2 },
        { header: 'Product', width: 5 },
        { header: 'Qty', width: 2, align: 'right' },
        { header: 'Price', width: 3, align: 'right' },
        { header: 'Amount', width: 2, align: 'right' },
      ],
      x.issueLines.map((l) => [l.product.code, l.product.name, `${l.qty} ${l.product.unit.shortName}`, money(l.unitPrice), money(l.amount)]),
    );
  }
  const settled =
    difference > 0
      ? { label: 'Customer pays', value: money(x.difference), strong: true }
      : difference < 0
        ? { label: x.settlement === 'REFUND_REQUESTED' ? 'To refund' : 'Customer credit', value: pdfMoney(-difference), strong: true }
        : { label: 'Difference', value: money('0.00'), strong: true };
  pdf.totals(
    [
      { label: 'Returned value', value: money(x.returnTotal) },
      ...(x.issueLines.length ? [{ label: 'New items', value: money(x.issueSubtotal) }] : []),
      ...(x.issueVat === '0.00' ? [] : [{ label: `VAT ${x.vatRate}%`, value: money(x.issueVat) }]),
      settled,
      ...(difference > 0 ? [{ label: 'Paid', value: money(x.paidAmount) }, { label: 'Due', value: money(x.due), strong: true }] : []),
    ],
    Math.abs(difference),
  );
  const received = x.payments.filter((p) => p.status === 'ACTIVE');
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
