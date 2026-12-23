import { formatBizDate } from '@shared/dates';
import { CUSTOMER_METHOD_LABELS, SUPPLIER_METHOD_LABELS, type PaymentView } from '@shared/schemas/payments';
import { toPaisa } from '@shared/units';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';

const money = (d: string): string => pdfMoney(toPaisa(d));

/**
 * Payment voucher or money receipt (trd.md §6.4 `/payments/:id/pdf`): the party, method, what it
 * paid, and the advance (supplier) or credit (customer) left.
 */
export async function paymentPdf(p: PaymentView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const out = p.direction === 'OUT';
  /** Money out to a customer is an approved cash refund (FR-A5-04). */
  const refund = out && p.partyType === 'CUSTOMER';
  const title = refund
    ? 'Refund voucher'
    : out
    ? p.method === 'CREDIT_BALANCE' ? 'Payment voucher (advance used)' : 'Payment voucher'
    : p.method === 'CREDIT_BALANCE' ? 'Money receipt (credit used)' : 'Money receipt';
  const pdf = new PdfKit({ title: p.status === 'VOIDED' ? `${title} (VOIDED)` : title, number: p.paymentNo, date: p.date, ...letterhead });
  pdf.facts([
    [out ? 'Paid to' : 'Received from', p.party ? `${p.party.name} (${p.party.code})` : 'Walk-in customer'],
    ['Method', (out && !refund ? SUPPLIER_METHOD_LABELS : CUSTOMER_METHOD_LABELS)[p.method]],
    ...(p.reference ? [['Reference', p.reference] as [string, string]] : []),
    ...(p.void ? [['Voided', `${p.void.reason} (${p.void.by})`] as [string, string]] : []),
    ...(p.note ? [['Note', p.note] as [string, string]] : []),
  ]);
  if (p.allocations.length) {
    pdf.table(
      [
        { header: 'Against', width: 4 },
        { header: 'Dated', width: 2 },
        { header: 'Amount', width: 2, align: 'right' },
      ],
      p.allocations.map((a) => [a.no, a.date ? formatBizDate(a.date) : '', money(a.amount)]),
    );
  }
  pdf.totals(
    [
      { label: 'Amount', value: money(p.amount), strong: true },
      ...(p.allocations.length ? [{ label: refund ? 'Refunded' : out ? 'Against purchases' : 'Against sales', value: money(p.allocated) }] : []),
      ...(p.unallocated === '0.00' ? [] : [{ label: out ? 'Left as advance' : 'Left as credit', value: money(p.unallocated) }]),
    ],
    toPaisa(p.amount),
  );
  return pdf.finish();
}
