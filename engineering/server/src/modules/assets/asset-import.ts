import type { AnyBulkWriteOperation } from 'mongoose';
import { z } from 'zod';
import { ASSET_STATUS_LABELS, ASSET_TYPE_LABELS, ASSET_TYPES } from '@shared/enums';
import { ASSET_COLUMNS, tagNoSchema } from '@shared/schemas/assets';
import type { ImportResult } from '@shared/schemas/common';
import { withTx } from '../../lib/db';
import { parseSheet } from '../../lib/excel/import-sheet';
import type { SheetColumn, SheetRow } from '../../lib/excel/workbook';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Employee } from '../employees/employee.model';
import { Asset, type AssetDoc } from './asset.model';

const blank = (v: unknown) => (v === '' ? undefined : v);
/** "Machine" or "MACHINE" both read as MACHINE. */
const typeByWord = new Map(ASSET_TYPES.flatMap((t) => [[t.toLowerCase(), t] as const, [ASSET_TYPE_LABELS[t].toLowerCase(), t] as const]));

const rowSchema = z.object({
  tagNo: tagNoSchema,
  name: z.string().trim().min(1, 'Enter a name').max(120),
  type: z.preprocess((v) => (typeof v === 'string' ? typeByWord.get(v.trim().toLowerCase()) ?? v : v), z.enum(ASSET_TYPES, { error: 'Write Machine, Tool, Vehicle, Computer or Other' })),
  serialNo: z.preprocess(blank, z.string().trim().max(60).optional()),
  notes: z.preprocess(blank, z.string().trim().max(500).optional()),
});

/**
 * FR-B3-05: adds new tags and updates the details of existing ones (matched by tag number). Status
 * and holders don't come from a sheet: assign and return in the app. Preview first, then commit.
 */
export async function importAssets(file: ArrayBuffer, commit: boolean, actor: Actor): Promise<ImportResult> {
  const sheet = await parseSheet(file, ASSET_COLUMNS, rowSchema, ['tagNo', 'name', 'type']);
  const errors = [...sheet.errors];
  const seen = new Map<string, number>();
  const rows = sheet.rows.filter(({ row, data }) => {
    const first = seen.get(data.tagNo);
    if (first !== undefined) {
      errors.push({ row, column: ASSET_COLUMNS.tagNo, message: `Tag ${data.tagNo} is also on row ${String(first)}` });
      return false;
    }
    seen.set(data.tagNo, row);
    return true;
  });
  errors.sort((a, b) => a.row - b.row);
  const existing = new Set((await Asset.find({ tagNo: { $in: rows.map((r) => r.data.tagNo) } }, { tagNo: 1 }).lean()).map((a) => a.tagNo));
  const toUpdate = rows.filter((r) => existing.has(r.data.tagNo)).length;
  const result: ImportResult = { committed: false, total: sheet.total, toCreate: rows.length - toUpdate, toUpdate, errors };
  if (!commit || errors.length > 0 || rows.length === 0) return result;

  await withTx(async (session) => {
    const fields = (d: (typeof rows)[number]['data']) => ({ name: d.name, nameLower: d.name.toLowerCase(), type: d.type, serialNo: d.serialNo ?? null, notes: d.notes ?? null });
    const updates: AnyBulkWriteOperation<AssetDoc>[] = rows.flatMap((r) =>
      existing.has(r.data.tagNo) ? [{ updateOne: { filter: { tagNo: r.data.tagNo }, update: { $set: fields(r.data) } } }] : [],
    );
    const fresh = rows.filter((r) => !existing.has(r.data.tagNo));
    if (updates.length) await Asset.bulkWrite(updates, { session, ordered: true });
    if (fresh.length) await Asset.insertMany(fresh.map((r) => ({ ...fields(r.data), tagNo: r.data.tagNo, createdBy: actor.id })), { session, ordered: true });
    await audit.record({ actor: actor.id, action: 'IMPORT', entity: 'Asset', after: { created: fresh.length, updated: updates.length } }, session);
  });
  return { ...result, committed: true };
}

export const ASSET_EXPORT_COLUMNS: readonly SheetColumn[] = [
  { header: ASSET_COLUMNS.tagNo, key: 'tagNo', width: 14 },
  { header: ASSET_COLUMNS.name, key: 'name', width: 30 },
  { header: ASSET_COLUMNS.type, key: 'type', width: 12 },
  { header: ASSET_COLUMNS.serialNo, key: 'serialNo', width: 20 },
  { header: ASSET_COLUMNS.notes, key: 'notes', width: 36 },
  { header: 'Status', key: 'status', width: 12 },
  { header: 'Holder', key: 'holder', width: 28 },
  { header: 'Since', key: 'heldSince', width: 12 },
];

export async function* assetExportRows(): AsyncGenerator<SheetRow> {
  const holders = new Map((await Employee.find({ _id: { $in: await Asset.distinct('holder', { holder: { $ne: null } }) } }, { code: 1, name: 1 }).lean()).map((e) => [String(e._id), `${e.name} (${e.code})`]));
  for await (const a of Asset.find({}, { history: 0, nameLower: 0 }).sort({ tagNo: 1 }).lean().cursor()) {
    yield {
      tagNo: a.tagNo,
      name: a.name,
      type: ASSET_TYPE_LABELS[a.type],
      serialNo: a.serialNo,
      notes: a.notes,
      status: ASSET_STATUS_LABELS[a.status],
      holder: a.holder ? (holders.get(String(a.holder)) ?? '') : '',
      heldSince: a.heldSince,
    };
  }
}
