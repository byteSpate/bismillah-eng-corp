/**
 * Pay sheet and pay slips (A4 PDF) and the Excel export (FR-B6-03). Admin downloads them; nothing
 * is sent to anyone (FR-B6-01: slips reach staff on paper).
 */
import type { Response } from 'express';
import { formatBizDate } from '@shared/dates';
import { PAYMENT_METHOD_LABELS } from '@shared/enums';
import type { RunView } from '@shared/schemas/payroll';
import { toPaisa } from '@shared/units';
import { sendWorkbook, type SheetColumn, type SheetRow } from '../../lib/excel/workbook';
import { PdfKit } from '../../lib/pdf/document';
import { pdfMoney } from '../../lib/pdf/money';
import * as settings from '../settings/settings.service';
import { monthLabel, paySheetDate } from './payroll.service';

/** "-12.50" → paisa, then grouped. */
const m = (amount: string): string =>
  pdfMoney(amount.startsWith('-') ? -toPaisa(amount.slice(1)) : toPaisa(amount));
const days = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const STATE_LABELS = { DRAFT: 'Draft', APPROVED: 'Approved', PAID: 'Paid' } as const;

function header(run: RunView): [string, string][] {
  return [
    ['Month', monthLabel(run.month)],
    ['Status', STATE_LABELS[run.state]],
    ['Working days', String(run.workingDays)],
    ...(run.paid
      ? ([['Paid', `${formatBizDate(run.paid.date)} · ${PAYMENT_METHOD_LABELS[run.paid.method]}`]] as [
          string,
          string,
        ][])
      : []),
    ...(run.expenseNo ? ([['Expense', run.expenseNo]] as [string, string][]) : []),
  ];
}

export async function paySheetPdf(run: RunView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({
    title: 'Pay sheet',
    number: monthLabel(run.month),
    date: paySheetDate(run),
    ...letterhead,
  });
  pdf.facts([...header(run), ['Employees', String(run.lines.length)]]);
  pdf.table(
    [
      { header: 'Code', width: 1.6 },
      { header: 'Name', width: 3 },
      { header: 'Days', width: 0.9, align: 'right' },
      { header: 'Absent', width: 1, align: 'right' },
      { header: 'Unpaid lv', width: 1.1, align: 'right' },
      { header: 'Gross', width: 1.8, align: 'right' },
      { header: 'Deductions', width: 1.8, align: 'right' },
      { header: 'Absence', width: 1.6, align: 'right' },
      { header: 'Adjust', width: 1.6, align: 'right' },
      { header: 'Net', width: 1.9, align: 'right' },
    ],
    run.lines.map((l) => [
      l.employee.code,
      l.employee.name,
      String(l.employedDays),
      days(l.absentDays),
      days(l.unpaidLeaveDays),
      m(l.gross),
      m(l.deductionsTotal),
      m(l.absenceDeduction),
      m(l.adjustment),
      m(l.net),
    ]),
  );
  pdf.totals(
    [{ label: 'Total net pay', value: m(run.totalNet), strong: true }],
    toPaisa(run.totalNet.replace('-', '')),
  );
  return pdf.finish();
}

/** One slip per page. */
export async function payslipsPdf(run: RunView): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const pdf = new PdfKit({
    title: 'Pay slips',
    number: monthLabel(run.month),
    date: paySheetDate(run),
    ...letterhead,
  });
  run.lines.forEach((l, i) => {
    if (i > 0) {
      pdf.doc.addPage();
      pdf.doc.y = 40;
    }
    pdf.doc
      .font('semibold')
      .fontSize(12)
      .text(`Pay slip · ${monthLabel(run.month)}`);
    pdf.doc.moveDown(0.5);
    pdf.facts([
      ['Employee', `${l.employee.name} (${l.employee.code})`],
      ['Designation', l.employee.designation],
      ['Days employed', `${String(l.employedDays)} of ${String(run.daysInMonth)}`],
      ['Present', days(l.presentDays)],
      ['Late', String(l.lateDays)],
      ['Absent', days(l.absentDays)],
      ['Leave (paid / unpaid)', `${days(l.paidLeaveDays)} / ${days(l.unpaidLeaveDays)}`],
    ]);
    pdf.table(
      [
        { header: 'Earnings and deductions', width: 4 },
        { header: 'Amount', width: 2, align: 'right' },
      ],
      [
        ['Basic', m(l.basic)],
        ...l.components.filter((c) => c.kind === 'ALLOWANCE').map((c) => [c.name, m(c.amount)]),
        ['Gross', m(l.gross)],
        ...l.components
          .filter((c) => c.kind === 'DEDUCTION')
          .map((c) => [`Less: ${c.name}`, m(`-${c.amount}`)]),
        ...(l.absenceDeduction === '0.00' ? [] : [['Less: absence', m(`-${l.absenceDeduction}`)]]),
        ...(l.adjustment === '0.00'
          ? []
          : [[`Adjustment${l.adjustmentNote ? `: ${l.adjustmentNote}` : ''}`, m(l.adjustment)]]),
      ],
    );
    pdf.totals([{ label: 'Net pay', value: m(l.net), strong: true }], toPaisa(l.net.replace('-', '')));
  });
  return pdf.finish();
}

const COLUMNS: SheetColumn[] = [
  { header: 'Code', key: 'code', width: 12 },
  { header: 'Name', key: 'name', width: 24 },
  { header: 'Designation', key: 'designation', width: 18 },
  { header: 'Days employed', key: 'employed', kind: 'integer' },
  { header: 'Present', key: 'present' },
  { header: 'Late', key: 'late', kind: 'integer' },
  { header: 'Absent', key: 'absent' },
  { header: 'Paid leave', key: 'paidLeave' },
  { header: 'Unpaid leave', key: 'unpaidLeave' },
  { header: 'Basic', key: 'basic', kind: 'money' },
  { header: 'Allowances', key: 'allowances', kind: 'money' },
  { header: 'Gross', key: 'gross', kind: 'money' },
  { header: 'Deductions', key: 'deductions', kind: 'money' },
  { header: 'Absence deduction', key: 'absence', kind: 'money' },
  { header: 'Adjustment', key: 'adjustment', kind: 'money' },
  { header: 'Adjustment note', key: 'note', width: 24 },
  { header: 'Net', key: 'net', kind: 'money' },
];

export async function sendRunXlsx(res: Response, run: RunView): Promise<void> {
  /** sendWorkbook streams rows; these are already in memory. */
  async function* rows(): AsyncGenerator<SheetRow> {
    for (const l of await Promise.resolve(run.lines)) {
      yield {
        code: l.employee.code,
        name: l.employee.name,
        designation: l.employee.designation,
        employed: l.employedDays,
        present: l.presentDays,
        late: l.lateDays,
        absent: l.absentDays,
        paidLeave: l.paidLeaveDays,
        unpaidLeave: l.unpaidLeaveDays,
        basic: l.basic,
        allowances: l.allowancesTotal,
        gross: l.gross,
        deductions: l.deductionsTotal,
        absence: l.absenceDeduction,
        adjustment: l.adjustment,
        note: l.adjustmentNote,
        net: l.net,
      };
    }
  }
  await sendWorkbook(
    res,
    { name: `payroll-${run.month}`, sheet: monthLabel(run.month), template: false },
    COLUMNS,
    rows,
  );
}
