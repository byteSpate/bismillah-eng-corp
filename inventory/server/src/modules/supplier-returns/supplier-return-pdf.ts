import { formatBizDate } from '@shared/dates';
import { DAMAGE_TYPE_LABELS, SUPPLIER_RETURN_RESOLUTION_LABELS } from '@shared/enums';
import type { SupplierReturnView } from '@shared/schemas/supplier-returns';
import { toPaisa } from '@shared/units';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';

const money = (d: string): string => pdfMoney(toPaisa(d));

/**
 * Supplier return slip (FR-A6-03, trd.md §6.4 `/supplier-returns/:id/pdf`): what went back, at our
 * cost, and what we expect for each line, with the credit due (owner's choice 2026-12-15).
 */
export async function supplierReturnPdf(r: SupplierReturnView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({ title: r.status === 'VOIDED' ? 'Supplier return slip (VOIDED)' : 'Supplier return slip', number: r.returnNo, date: r.date, ...letterhead });
  pdf.facts([
    ['Supplier', `${r.supplier.name} (${r.supplier.code})`],
    ...(r.createdBy ? [['Prepared by', r.createdBy] as [string, string]] : []),
    ...(r.note ? [['Note', r.note] as [string, string]] : []),
    ...(r.void ? [['Voided', `${r.void.reason} (${r.void.by})`] as [string, string]] : []),
  ]);
  pdf.table(
    [
      { header: 'Product', width: 2 },
      { header: 'Name', width: 4 },
      { header: 'Damage', width: 3 },
      { header: 'Qty', width: 2, align: 'right' },
      { header: 'Unit cost', width: 2, align: 'right' },
      { header: 'Value', width: 2, align: 'right' },
      { header: 'We ask for', width: 2 },
    ],
    r.lines.map((l) => [
      l.product.code,
      l.product.name,
      `${l.damage.damageNo} ${DAMAGE_TYPE_LABELS[l.damage.type]}`,
      `${l.qty} ${l.product.unit.shortName}`,
      money(l.unitCost),
      money(l.value),
      SUPPLIER_RETURN_RESOLUTION_LABELS[l.resolution],
    ]),
  );
  pdf.totals(
    [
      { label: 'Returned value', value: money(r.value) },
      { label: 'Credit', value: money(r.creditAmount), strong: true },
    ],
    toPaisa(r.creditAmount),
  );
  if (r.settlements.length) {
    pdf.doc.moveDown(1);
    pdf.table(
      [
        { header: 'Settled', width: 2 },
        { header: 'Date', width: 2 },
        { header: 'Lines', width: 6 },
        { header: 'Credit', width: 2, align: 'right' },
      ],
      r.settlements.map((s) => [
        s.kind === 'REPLACEMENT' ? 'Replacement' : 'Credit',
        formatBizDate(s.date),
        s.lines.map((x) => `${x.productCode} × ${x.qty}`).join(', '),
        s.kind === 'CREDIT' ? pdfMoney(s.lines.reduce((sum, x) => sum + toPaisa(x.amount), 0)) : '',
      ]),
    );
  }
  return pdf.finish();
}

