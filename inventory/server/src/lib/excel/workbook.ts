import type { Writable } from 'node:stream';
import type { Response } from 'express';
import ExcelJS from 'exceljs';

/** Streams .xlsx with frozen header rows and numeric money/qty columns (trd.md §5.7). */
export type CellKind = 'text' | 'money' | 'qty' | 'integer';
export interface SheetColumn {
  header: string;
  key: string;
  width?: number;
  kind?: CellKind;
}
export type SheetRow = Record<string, string | number | null | undefined>;
export interface SheetSpec {
  name: string;
  columns: readonly SheetColumn[];
  rows: Iterable<SheetRow> | AsyncIterable<SheetRow>;
}

const FORMATS: Record<CellKind, string | undefined> = {
  text: undefined,
  money: '#,##0.00',
  qty: '#,##0.000',
  integer: '0',
};
const FORMULA_START = /^[=+\-@\t\r]/;

/** Text that a spreadsheet would run as a formula gets a leading apostrophe (CSV/Excel injection). */
export function safeCell(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

function cellValue(value: string | number | null | undefined, kind: CellKind): string | number | null {
  if (value === null || value === undefined) return null;
  if (kind === 'text') return safeCell(String(value));
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : safeCell(String(value));
}

export async function writeWorkbook(output: Writable, sheets: readonly SheetSpec[]): Promise<void> {
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: true, useSharedStrings: false });
  for (const spec of sheets) {
    const ws = wb.addWorksheet(spec.name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = spec.columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.width ?? 16,
      style: FORMATS[c.kind ?? 'text'] ? { numFmt: FORMATS[c.kind ?? 'text'] } : {},
    }));
    ws.getRow(1).font = { bold: true };
    for await (const row of spec.rows) {
      const values: Record<string, string | number | null> = {};
      for (const c of spec.columns) values[c.key] = cellValue(row[c.key], c.kind ?? 'text');
      ws.addRow(values).commit();
    }
    ws.commit();
  }
  await wb.commit();
}

/** Reads the first sheet of an upload as row objects keyed by header. Formulas give their value. */
export async function readFirstSheet(buffer: ArrayBuffer): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) return { headers: [], rows: [] };
  const headers: string[] = [];
  ws.getRow(1).eachCell((cell, col) => {
    headers[col - 1] = cell.text.trim();
  });
  const rows: Record<string, string>[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const record: Record<string, string> = {};
    headers.forEach((h, i) => {
      record[h] = row.getCell(i + 1).text.trim();
    });
    if (Object.values(record).some((v) => v !== '')) rows.push(record);
  });
  return { headers, rows };
}

/** Streams one sheet as an .xlsx download. `template` sends the headers only (no rows). */
export async function sendWorkbook(
  res: Response,
  file: { name: string; sheet: string; template: boolean },
  columns: readonly SheetColumn[],
  rows: () => AsyncIterable<SheetRow>,
): Promise<void> {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${file.name}${file.template ? '-template' : ''}.xlsx"`);
  await writeWorkbook(res, [{ name: file.sheet, columns, rows: file.template ? [] : rows() }]);
  res.end();
}
