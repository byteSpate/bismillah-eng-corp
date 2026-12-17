import type { AnyBulkWriteOperation } from 'mongoose';
import { z } from 'zod';
import { emailSchema, phoneSchema, type ImportResult } from '@shared/schemas/common';
import { SUPPLIER_COLUMNS } from '@shared/schemas/parties';
import { fromPaisa, moneySchema } from '@shared/units';
import { withTx } from '../../lib/db';
import { parseSheet, stripThousands } from '../../lib/excel/import-sheet';
import type { SheetColumn, SheetRow } from '../../lib/excel/workbook';
import { nextCodes } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { matchRows } from '../parties/party-import';
import { isLocked } from '../opening/opening.service';
import { Supplier, type SupplierDoc } from './supplier.model';

const blank = (v: unknown) => (v === '' ? undefined : v);

const rowSchema = z.object({
  code: z.preprocess(blank, z.string().trim().toUpperCase().regex(/^ESUP-\d{6}$/, 'Codes look like ESUP-000001').optional()),
  name: z.string().trim().min(1, 'Enter a name').max(120),
  phone: z.preprocess(blank, phoneSchema.optional()),
  email: z.preprocess(blank, emailSchema.optional()),
  address: z.preprocess(blank, z.string().trim().max(300).optional()),
  isSubcontractor: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
    z.enum(['', 'yes', 'no'], { error: 'Write Yes or No' }).optional(),
  ),
  openingPayable: z.preprocess((v) => blank(stripThousands(v)), moneySchema.optional()),
});

/** As customers, except phones need not be unique: a phone matches only when one supplier has it. */
export async function importSuppliers(file: ArrayBuffer, commit: boolean, actor: Actor): Promise<ImportResult> {
  const sheet = await parseSheet(file, SUPPLIER_COLUMNS, rowSchema, ['name', 'phone']);
  const keys = sheet.rows.map((r) => ({ ...r, data: { ...r.data, code: r.data.code ?? null, phone: r.data.phone ?? null } }));
  const existing = await Supplier.find(
    { $or: [{ code: { $in: keys.flatMap((k) => k.data.code ?? []) } }, { phone: { $in: keys.flatMap((k) => k.data.phone ?? []) } }] },
    { code: 1, phone: 1, openingPayable: 1 },
  ).lean();
  const { matched, errors } = matchRows(
    keys,
    existing.map((s) => ({ _id: s._id, code: s.code, phone: s.phone, opening: s.openingPayable })),
    { label: 'supplier', uniquePhone: false, columns: { code: SUPPLIER_COLUMNS.code, phone: SUPPLIER_COLUMNS.phone } },
  );
  const allErrors = [...sheet.errors, ...errors];
  const locked = await isLocked();
  const ok = matched.filter(({ row, data, target }) => {
    const opening = data.openingPayable ?? (target ? target.opening : 0);
    if (locked && opening !== (target?.opening ?? 0)) {
      allErrors.push({ row, column: SUPPLIER_COLUMNS.openingPayable, message: 'The opening balance is locked: change it from Opening balance, with a reason' });
      return false;
    }
    return true;
  });
  allErrors.sort((a, b) => a.row - b.row);

  const toUpdate = ok.filter((m) => m.target).length;
  const result: ImportResult = { committed: false, total: sheet.total, toCreate: ok.length - toUpdate, toUpdate, errors: allErrors };
  if (!commit || allErrors.length > 0 || ok.length === 0) return result;

  await withTx(async (session) => {
    const fields = (d: (typeof ok)[number]['data']) => ({
      name: d.name,
      nameLower: d.name.toLowerCase(),
      phone: d.phone,
      email: d.email ?? null,
      address: d.address ?? null,
      ...(d.isSubcontractor ? { isSubcontractor: d.isSubcontractor === 'yes' } : {}),
      ...(d.openingPayable !== undefined ? { openingPayable: d.openingPayable } : {}),
    });
    const updates: AnyBulkWriteOperation<SupplierDoc>[] = ok.flatMap((m) =>
      m.target ? [{ updateOne: { filter: { _id: m.target._id }, update: { $set: fields(m.data) } } }] : [],
    );
    const fresh = ok.filter((m) => !m.target);
    const codes = await nextCodes('ESUP', fresh.length, session);
    if (updates.length) await Supplier.bulkWrite(updates, { session, ordered: true });
    if (fresh.length) {
      await Supplier.insertMany(
        fresh.map((m, i) => ({ ...fields(m.data), code: codes[i], createdBy: actor.id })),
        { session, ordered: true },
      );
    }
    await audit.record(
      { actor: actor.id, action: 'IMPORT', entity: 'Supplier', after: { created: fresh.length, updated: updates.length } },
      session,
    );
  });
  return { ...result, committed: true };
}

export const SUPPLIER_EXPORT_COLUMNS: readonly SheetColumn[] = [
  { header: SUPPLIER_COLUMNS.code, key: 'code', width: 14 },
  { header: SUPPLIER_COLUMNS.name, key: 'name', width: 30 },
  { header: SUPPLIER_COLUMNS.phone, key: 'phone', width: 14 },
  { header: SUPPLIER_COLUMNS.email, key: 'email', width: 24 },
  { header: SUPPLIER_COLUMNS.address, key: 'address', width: 36 },
  { header: SUPPLIER_COLUMNS.isSubcontractor, key: 'isSubcontractor', width: 14 },
  { header: SUPPLIER_COLUMNS.openingPayable, key: 'openingPayable', kind: 'money' },
  { header: 'Balance', key: 'balance', kind: 'money' },
  { header: 'Active', key: 'active', width: 8 },
];

export async function* supplierExportRows(): AsyncGenerator<SheetRow> {
  for await (const s of Supplier.find({}, { nameLower: 0 }).sort({ code: 1 }).lean().cursor()) {
    yield {
      code: s.code,
      name: s.name,
      phone: s.phone,
      email: s.email,
      address: s.address,
      isSubcontractor: s.isSubcontractor ? 'Yes' : 'No',
      openingPayable: fromPaisa(s.openingPayable),
      balance: fromPaisa(s.balance),
      active: s.isActive ? 'Yes' : 'No',
    };
  }
}
