/**
 * The month report (prd.md FR-B4-05, app-flow.md §6.3): employees × days, with Present / Late /
 * Absent / Leave counts. Admin sees everyone, a Manager their team. Excel carries the full grid; the
 * A4 PDF carries the totals (a 31-day grid doesn't fit the page).
 */
import type { Response } from 'express';
import { formatBizDate, todayBizDate } from '@shared/dates';
import { ATTENDANCE_STATUS_LABELS, STATUS_CODES, type AttendanceReport, type AttendanceStatus } from '@shared/schemas/attendance';
import { sendWorkbook, type SheetColumn, type SheetRow } from '../../lib/excel/workbook';
import { PdfKit } from '../../lib/pdf/document';
import type { Actor } from '../../middlewares/authenticate';
import { Employee } from '../employees/employee.model';
import { visibleEmployeeIds } from '../employees/team';
import { datesBetween } from '../holidays/holidays.service';
import * as settings from '../settings/settings.service';
import { Attendance } from './attendance.model';
import { datesOfMonth, dayKindOf } from './day-rules';

export async function report(month: string, actor: Actor): Promise<AttendanceReport> {
  const dates = datesOfMonth(month);
  const first = dates[0] ?? `${month}-01`;
  const last = dates[dates.length - 1] ?? first;
  const [rules, holidays, visible] = await Promise.all([settings.get('attendance'), datesBetween(first, last), visibleEmployeeIds(actor)]);
  const days = dates.map((date) => ({ date, dayKind: dayKindOf(date, rules, holidays) }));
  const scope = visible ? { _id: { $in: visible } } : {};
  const records = await Attendance.find({ date: { $gte: first, $lte: last }, ...(visible ? { employee: { $in: visible } } : {}) }).lean();
  const withRecords = [...new Set(records.map((r) => String(r.employee)))];
  // On the books some day this month, and active or with a record in it.
  const employees = await Employee.find({
    ...scope,
    joinDate: { $lte: last },
    $and: [{ $or: [{ exitDate: null }, { exitDate: { $gte: first } }] }, { $or: [{ isActive: true }, { _id: { $in: withRecords } }] }],
  })
    .sort({ nameLower: 1 })
    .lean();
  const byKey = new Map(records.map((r) => [`${String(r.employee)}|${r.date}`, r]));
  const today = todayBizDate();

  const rows = employees.map((e) => {
    const counts = { present: 0, late: 0, absent: 0, onLeave: 0, missingCheckOut: 0, pending: 0 };
    const cells = days.map(({ date, dayKind }): AttendanceStatus | null => {
      if (date < e.joinDate || (e.exitDate && date > e.exitDate) || date > today) return null;
      const r = byKey.get(`${String(e._id)}|${date}`);
      if (r) {
        if (r.status === 'PRESENT' || r.status === 'LATE') counts.present += 1;
        if (r.status === 'LATE') counts.late += 1;
        if (r.status === 'ABSENT') counts.absent += 1;
        if (r.status === 'ON_LEAVE') counts.onLeave += 1;
        if (r.missingCheckOut) counts.missingCheckOut += 1;
        if (r.approval === 'PENDING') counts.pending += 1;
        return r.status;
      }
      return dayKind === 'WORKDAY' ? null : dayKind;
    });
    return { employee: { id: String(e._id), code: e.code, name: e.name, designation: e.designation }, cells, ...counts };
  });
  return { month, days, rows };
}

const monthLabel = (month: string): string => formatBizDate(`${month}-01`).slice(3);

export async function sendReportXlsx(res: Response, r: AttendanceReport): Promise<void> {
  const columns: SheetColumn[] = [
    { header: 'Code', key: 'code', width: 12 },
    { header: 'Name', key: 'name', width: 24 },
    ...r.days.map((d) => ({ header: d.date.slice(8), key: d.date, width: 4 })),
    { header: 'Present', key: 'present', kind: 'integer' as const, width: 9 },
    { header: 'Late', key: 'late', kind: 'integer' as const, width: 7 },
    { header: 'Absent', key: 'absent', kind: 'integer' as const, width: 8 },
    { header: 'Leave', key: 'onLeave', kind: 'integer' as const, width: 7 },
    { header: 'Missing out', key: 'missingCheckOut', kind: 'integer' as const, width: 11 },
    { header: 'Pending', key: 'pending', kind: 'integer' as const, width: 9 },
  ];
  async function* rows(): AsyncIterable<SheetRow> {
    for (const row of r.rows) {
      const out: SheetRow = {
        code: row.employee.code,
        name: row.employee.name,
        present: row.present,
        late: row.late,
        absent: row.absent,
        onLeave: row.onLeave,
        missingCheckOut: row.missingCheckOut,
        pending: row.pending,
      };
      r.days.forEach((d, i) => {
        const cell = row.cells[i];
        out[d.date] = cell ? STATUS_CODES[cell] : '';
      });
      yield await Promise.resolve(out);
    }
  }
  await sendWorkbook(res, { name: `attendance-${r.month}`, sheet: `Attendance ${r.month}`, template: false }, columns, rows);
}

export async function reportPdf(r: AttendanceReport): Promise<Buffer> {
  const letterhead = await settings.letterhead();
  const last = r.days[r.days.length - 1]?.date ?? `${r.month}-01`;
  const pdf = new PdfKit({ title: 'Attendance report', number: monthLabel(r.month), date: last, ...letterhead });
  const workdays = r.days.filter((d) => d.dayKind === 'WORKDAY').length;
  pdf.facts([
    ['Month', monthLabel(r.month)],
    ['Workdays', String(workdays)],
    ['Employees', String(r.rows.length)],
  ]);
  pdf.table(
    [
      { header: 'Code', width: 2 },
      { header: 'Name', width: 4 },
      { header: 'Present', width: 1.4, align: 'right' },
      { header: 'Late', width: 1.2, align: 'right' },
      { header: 'Absent', width: 1.4, align: 'right' },
      { header: ATTENDANCE_STATUS_LABELS.ON_LEAVE, width: 1.4, align: 'right' },
      { header: 'Missing out', width: 1.6, align: 'right' },
      { header: 'Pending', width: 1.4, align: 'right' },
    ],
    r.rows.map((row) => [
      row.employee.code,
      row.employee.name,
      String(row.present),
      String(row.late),
      String(row.absent),
      String(row.onLeave),
      String(row.missingCheckOut),
      String(row.pending),
    ]),
  );
  return pdf.finish();
}
