import type { AnyBulkWriteOperation } from 'mongoose';
import { z } from 'zod';
import { CUSTOMER_TYPES, CUSTOMER_TYPE_LABELS } from '@shared/enums';
import { can } from '@shared/permissions';
import { emailSchema, phoneSchema, type ImportResult } from '@shared/schemas/common';
import { CUSTOMER_COLUMNS } from '@shared/schemas/parties';
import { fromPaisa, moneySchema } from '@shared/units';
import { withTx } from '../../lib/db';
import { parseSheet, stripThousands } from '../../lib/excel/import-sheet';
import type { SheetColumn, SheetRow } from '../../lib/excel/workbook';
import { nextCodes } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { matchRows } from '../parties/party-import';
import { isLocked } from '../opening/opening.service';
import { Customer, type CustomerDoc } from './customer.model';

const blank = (v: unknown) => (v === '' ? undefined : v);
const text = (max: number) => z.preprocess(blank, z.string().trim().max(max).optional());
const typeByLabel = new Map(CUSTOMER_TYPES.flatMap((t) => [[t.toLowerCase(), t], [CUSTOMER_TYPE_LABELS[t].toLowerCase(), t]]));

const rowSchema = z.object({
  code: z.preprocess(blank, z.string().trim().toUpperCase().regex(/^CUS-\d{6}$/, 'Codes look like CUS-000001').optional()),
  name: z.string().trim().min(1, 'Enter a name').max(120),
  type: z
    .string()
    .trim()
    .transform((v, ctx) => {
      const t = typeByLabel.get(v.toLowerCase());
      if (!t) {
        ctx.addIssue({ code: 'custom', message: 'Type is Retail or Distributor' });
        return z.NEVER;
      }
      return t;
    }),
  phone: z.preprocess(blank, phoneSchema.optional()),
  email: z.preprocess(blank, emailSchema.optional()),
  address: text(300),
  binNo: text(30),
  creditLimit: z.preprocess((v) => blank(stripThousands(v)), moneySchema.optional()),
  openingDue: z.preprocess((v) => blank(stripThousands(v)), moneySchema.optional()),
});

/**
 * Dry run unless `commit`. A row with a code updates that customer, a row without one updates the
 * customer with its phone, otherwise it adds a customer (new code). Opening due: Admin only.
 */
export async function importCustomers(file: ArrayBuffer, commit: boolean, actor: Actor): Promise<ImportResult> {
  const sheet = await parseSheet(file, CUSTOMER_COLUMNS, rowSchema, ['name', 'type', 'phone']);
  const keys = sheet.rows.map((r) => ({ ...r, data: { ...r.data, code: r.data.code ?? null, phone: r.data.phone ?? null } }));
  const existing = await Customer.find(
    { $or: [{ code: { $in: keys.flatMap((k) => k.data.code ?? []) } }, { phone: { $in: keys.flatMap((k) => k.data.phone ?? []) } }] },
    { code: 1, phone: 1, openingDue: 1 },
  ).lean();
  const { matched, errors } = matchRows(
    keys,
    existing.map((c) => ({ _id: c._id, code: c.code, phone: c.phone, opening: c.openingDue })),
    { label: 'customer', uniquePhone: true, columns: { code: CUSTOMER_COLUMNS.code, phone: CUSTOMER_COLUMNS.phone } },
  );
  const allErrors = [...sheet.errors, ...errors];
  const mayOpen = can(actor.role, 'opening.manage');
  const locked = await isLocked();
  const ok = matched.filter(({ row, data, target }) => {
    const opening = data.openingDue ?? (target ? target.opening : 0);
    if (locked && opening !== (target?.opening ?? 0)) {
      allErrors.push({ row, column: CUSTOMER_COLUMNS.openingDue, message: 'The opening balance is locked: change it from Opening balance, with a reason' });
      return false;
    }
    if (!mayOpen && opening !== (target?.opening ?? 0)) {
      allErrors.push({ row, column: CUSTOMER_COLUMNS.openingDue, message: 'Only Admin can set opening dues' });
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
      type: d.type,
      phone: d.phone,
      email: d.email ?? null,
      address: d.address ?? null,
      binNo: d.binNo ?? null,
      creditLimit: d.creditLimit ?? null,
      ...(d.openingDue !== undefined ? { openingDue: d.openingDue } : {}),
    });
    const updates: AnyBulkWriteOperation<CustomerDoc>[] = ok.flatMap((m) =>
      m.target ? [{ updateOne: { filter: { _id: m.target._id }, update: { $set: fields(m.data) } } }] : [],
    );
    const fresh = ok.filter((m) => !m.target);
    const codes = await nextCodes('CUS', fresh.length, session);
    if (updates.length) await Customer.bulkWrite(updates, { session, ordered: true });
    if (fresh.length) {
      await Customer.insertMany(
        fresh.map((m, i) => ({ ...fields(m.data), code: codes[i], createdBy: actor.id })),
        { session, ordered: true },
      );
    }
    await audit.record(
      { actor: actor.id, action: 'IMPORT', entity: 'Customer', after: { created: fresh.length, updated: updates.length } },
      session,
    );
  });
  return { ...result, committed: true };
}

export const CUSTOMER_EXPORT_COLUMNS: readonly SheetColumn[] = [
  { header: CUSTOMER_COLUMNS.code, key: 'code', width: 14 },
  { header: CUSTOMER_COLUMNS.name, key: 'name', width: 30 },
  { header: CUSTOMER_COLUMNS.type, key: 'type', width: 12 },
  { header: CUSTOMER_COLUMNS.phone, key: 'phone', width: 14 },
  { header: CUSTOMER_COLUMNS.email, key: 'email', width: 24 },
  { header: CUSTOMER_COLUMNS.address, key: 'address', width: 36 },
  { header: CUSTOMER_COLUMNS.binNo, key: 'binNo', width: 14 },
  { header: CUSTOMER_COLUMNS.creditLimit, key: 'creditLimit', kind: 'money' },
  { header: CUSTOMER_COLUMNS.openingDue, key: 'openingDue', kind: 'money' },
  { header: 'Balance', key: 'balance', kind: 'money' },
  { header: 'Active', key: 'active', width: 8 },
];

export async function* customerExportRows(): AsyncGenerator<SheetRow> {
  for await (const c of Customer.find({}, { nameLower: 0 }).sort({ code: 1 }).lean().cursor()) {
    yield {
      code: c.code,
      name: c.name,
      type: CUSTOMER_TYPE_LABELS[c.type],
      phone: c.phone,
      email: c.email,
      address: c.address,
      binNo: c.binNo,
      creditLimit: c.creditLimit === null ? null : fromPaisa(c.creditLimit),
      openingDue: fromPaisa(c.openingDue),
      balance: fromPaisa(c.balance),
      active: c.isActive ? 'Yes' : 'No',
    };
  }
}
