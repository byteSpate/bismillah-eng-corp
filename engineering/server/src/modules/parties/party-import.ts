import type { Types } from 'mongoose';
import type { ImportError } from '@shared/schemas/common';

/** The fields every party row and record share, for matching an import row to a record. */
export interface PartyKey {
  code: string | null;
  phone: string | null;
}
export interface ExistingParty {
  _id: Types.ObjectId;
  code: string;
  phone: string | null;
  opening: number;
}

/**
 * Decides, for each row, which record it updates (by code, else by a phone that only one record
 * has) or that it creates one. Reports codes that don't exist, a code or phone twice in the file,
 * and a phone that belongs to another record when phones must be unique.
 */
export function matchRows<R extends PartyKey>(
  rows: readonly { row: number; data: R }[],
  existing: readonly ExistingParty[],
  opts: { label: string; uniquePhone: boolean; columns: { code: string; phone: string } },
): { matched: { row: number; data: R; target: ExistingParty | null }[]; errors: ImportError[] } {
  const byCode = new Map(existing.map((p) => [p.code, p]));
  const byPhone = new Map<string, ExistingParty[]>();
  for (const p of existing) if (p.phone) byPhone.set(p.phone, [...(byPhone.get(p.phone) ?? []), p]);

  const errors: ImportError[] = [];
  const matched: { row: number; data: R; target: ExistingParty | null }[] = [];
  const codeSeen = new Map<string, number>();
  const phoneSeen = new Map<string, number>();

  for (const { row, data } of rows) {
    const before = errors.length;
    const fail = (column: string, message: string) => errors.push({ row, column, message });
    if (data.code) {
      const first = codeSeen.get(data.code);
      if (first !== undefined) fail(opts.columns.code, `Code ${data.code} is also on row ${first}`);
      codeSeen.set(data.code, row);
    }
    if (data.phone) {
      const first = phoneSeen.get(data.phone);
      if (first !== undefined && opts.uniquePhone) fail(opts.columns.phone, `Phone ${data.phone} is also on row ${first}`);
      phoneSeen.set(data.phone, row);
    }

    let target: ExistingParty | null = null;
    if (data.code) {
      target = byCode.get(data.code) ?? null;
      if (!target) fail(opts.columns.code, `No ${opts.label} has code ${data.code}. Leave the code empty to add a new one.`);
    } else if (data.phone) {
      const same = byPhone.get(data.phone) ?? [];
      if (same.length === 1) target = same[0] ?? null;
      else if (same.length > 1) fail(opts.columns.phone, `More than one ${opts.label} has this phone; put the code in the row.`);
    }
    if (opts.uniquePhone && data.phone) {
      const owner = byPhone.get(data.phone)?.[0];
      if (owner && target && !owner._id.equals(target._id)) {
        fail(opts.columns.phone, `Phone ${data.phone} belongs to ${owner.code}`);
      }
    }
    if (errors.length === before) matched.push({ row, data, target });
  }
  return { matched, errors };
}
