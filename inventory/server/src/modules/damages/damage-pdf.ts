import { formatBizDate, todayBizDate } from '@shared/dates';
import { DAMAGE_TYPE_LABELS } from '@shared/enums';
import type { DamageReportQuery, DamageView } from '@shared/schemas/damages';
import { toPaisa } from '@shared/units';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';

const STATE_LABELS: Record<DamageView['state'], string> = {
  HELD: 'Held',
  RETURNED_TO_SUPPLIER: 'Returned to supplier',
  WRITTEN_OFF: 'Written off',
  RESTORED: 'Restored',
};

/** Damage report (FR-A6-03, trd.md §6.4 `/damages/report.pdf`): the filtered records with totals. */
export async function damageReportPdf(rows: readonly DamageView[], q: DamageReportQuery): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const today = todayBizDate();
  const pdf = new PdfKit({ title: 'Damage report', number: `${String(rows.length)} records`, date: today, ...letterhead });
  const period =
    q.from && q.to ? `${formatBizDate(q.from)} – ${formatBizDate(q.to)}` : q.from ? `From ${formatBizDate(q.from)}` : q.to ? `Up to ${formatBizDate(q.to)}` : 'All dates';
  pdf.facts([
    ['Period', period],
    ...(q.type ? [['Type', DAMAGE_TYPE_LABELS[q.type]] as [string, string]] : []),
    ...(q.state ? [['State', STATE_LABELS[q.state]] as [string, string]] : []),
  ]);
  pdf.table(
    [
      { header: 'Damage', width: 3 },
      { header: 'Date', width: 2 },
      { header: 'Product', width: 5 },
      { header: 'Type', width: 2 },
      { header: 'Qty', width: 2, align: 'right' },
      { header: 'Value', width: 2, align: 'right' },
      { header: 'State', width: 3 },
      { header: 'Reason', width: 5 },
    ],
    rows.map((d) => [
      d.damageNo,
      formatBizDate(d.date),
      `${d.product.name} (${d.product.code})`,
      DAMAGE_TYPE_LABELS[d.type],
      `${d.qty} ${d.product.unit.shortName}`,
      pdfMoney(toPaisa(d.value)),
      STATE_LABELS[d.state],
      d.reason,
    ]),
  );
  const sum = (pick: (d: DamageView) => boolean) => rows.filter(pick).reduce((s, d) => s + toPaisa(d.value), 0);
  const total = sum(() => true);
  pdf.totals(
    [
      { label: 'Held', value: pdfMoney(sum((d) => d.state === 'HELD')) },
      { label: 'Written off', value: pdfMoney(sum((d) => d.state === 'WRITTEN_OFF')) },
      { label: 'Total at cost', value: pdfMoney(total), strong: true },
    ],
    total,
  );
  return pdf.finish();
}
