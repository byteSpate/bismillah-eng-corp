import type { z } from 'zod';
import { MAX_IMPORT_ROWS, type ImportError } from '@shared/schemas/common';
import { AppError } from '../errors';
import { readFirstSheet } from './workbook';

export interface ParsedRow<T> {
  /** Excel row number (the header is row 1). */
  row: number;
  data: T;
}

/**
 * Reads an uploaded sheet whose headers are `columns`' values and parses each row with `rowSchema`
 * (keys = `columns`' keys, values = cell text). Missing columns or too many rows fail the whole file;
 * bad cells become row errors, one per cell.
 */
export async function parseSheet<F extends string, S extends z.ZodType>(
  file: ArrayBuffer,
  columns: Readonly<Record<F, string>>,
  rowSchema: S,
  required: readonly F[],
): Promise<{ total: number; rows: ParsedRow<z.output<S>>[]; errors: ImportError[] }> {
  const sheet = await readFirstSheet(file).catch(() => {
    throw new AppError('VALIDATION_FAILED', "This file couldn't be read. Upload the .xlsx template.");
  });
  const fields = Object.keys(columns) as F[];
  const missing = required.filter((f) => !sheet.headers.includes(columns[f]));
  if (missing.length) {
    throw new AppError(
      'VALIDATION_FAILED',
      `The sheet is missing these columns: ${missing.map((f) => columns[f]).join(', ')}. Use the template.`,
    );
  }
  if (sheet.rows.length > MAX_IMPORT_ROWS) {
    throw new AppError('BUSINESS_RULE', `A file can hold at most ${MAX_IMPORT_ROWS.toLocaleString('en')} rows.`);
  }

  const rows: ParsedRow<z.output<S>>[] = [];
  const errors: ImportError[] = [];
  sheet.rows.forEach((raw, i) => {
    const row = i + 2;
    const input = Object.fromEntries(fields.map((f) => [f, raw[columns[f]] ?? '']));
    const parsed = rowSchema.safeParse(input);
    if (parsed.success) {
      rows.push({ row, data: parsed.data });
      return;
    }
    const reported = new Set<string>();
    for (const issue of parsed.error.issues) {
      const field = fields.find((f) => f === issue.path[0]);
      const key = field ?? '';
      if (reported.has(key)) continue;
      reported.add(key);
      errors.push({ row, column: field ? columns[field] : null, message: issue.message });
    }
  });
  return { total: sheet.rows.length, rows, errors };
}

/** Excel shows "1,200.50"; the API's decimal strings have no separators. */
export function stripThousands(value: unknown): unknown {
  return typeof value === 'string' ? value.replaceAll(',', '') : value;
}
