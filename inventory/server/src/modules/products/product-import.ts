import type { AnyBulkWriteOperation, Types } from 'mongoose';
import { z } from 'zod';
import {
  MAX_IMPORT_ROWS,
  PRODUCT_COLUMNS,
  productCodeSchema,
  type ImportError,
  type ProductImportResult,
} from '@shared/schemas/catalog';
import { fromMilli, fromPaisa, moneySchema, qtySchema } from '@shared/units';
import { withTx } from '../../lib/db';
import { AppError } from '../../lib/errors';
import { readFirstSheet, type SheetColumn, type SheetRow } from '../../lib/excel/workbook';
import * as audit from '../audit/audit.service';
import { Category } from '../categories/category.model';
import { Unit } from '../units/unit.model';
import { Product, nameLowerOf, type ProductDoc } from './product.model';
import { isWhole } from './products.service';

type Field = keyof typeof PRODUCT_COLUMNS;
const FIELDS = Object.keys(PRODUCT_COLUMNS) as Field[];

/** Excel shows "1,200.50"; the API's decimal strings have no separators. */
const number = (schema: typeof moneySchema) =>
  z.preprocess((v) => (typeof v === 'string' ? v.replaceAll(',', '') : v), schema);

const rowSchema = z.object({
  code: productCodeSchema,
  name: z.string().trim().min(1, 'Enter a name').max(120),
  category: z.string().trim().min(1, 'Enter a category'),
  unit: z.string().trim().min(1, 'Enter a unit'),
  buyPrice: number(moneySchema),
  shopPrice: number(moneySchema),
  wholesalePrice: number(moneySchema),
  minStock: z.preprocess((v) => (v === '' ? '0' : v), number(qtySchema)),
});
type ParsedRow = z.infer<typeof rowSchema>;

type Fields = Pick<
  ProductDoc,
  | 'code'
  | 'name'
  | 'nameLower'
  | 'category'
  | 'unit'
  | 'buyPrice'
  | 'shopPrice'
  | 'wholesalePrice'
  | 'minStock'
>;

/** Lower-cased names → id. Units match their name or short name. Inactive ones don't match. */
async function lookups(): Promise<{
  categories: Map<string, Types.ObjectId>;
  units: Map<string, { id: Types.ObjectId; allowDecimals: boolean; shortName: string }>;
}> {
  const [cats, units] = await Promise.all([
    Category.find({ isActive: true }, { name: 1 }).lean(),
    Unit.find({ isActive: true }, { name: 1, shortName: 1, allowDecimals: 1 }).lean(),
  ]);
  const unitMap = new Map<string, { id: Types.ObjectId; allowDecimals: boolean; shortName: string }>();
  for (const u of units) {
    const ref = { id: u._id, allowDecimals: u.allowDecimals, shortName: u.shortName };
    unitMap.set(u.name.toLowerCase(), ref);
    unitMap.set(u.shortName.toLowerCase(), ref);
  }
  return { categories: new Map(cats.map((c) => [c.name.toLowerCase(), c._id])), units: unitMap };
}

/**
 * Checks every row, then (only with `commit` and no errors) creates new codes and updates
 * existing ones in one transaction. Stock, cost and the active flag are never touched.
 */
export async function importProducts(
  file: ArrayBuffer,
  commit: boolean,
  actorId: string,
): Promise<ProductImportResult> {
  const sheet = await readFirstSheet(file).catch(() => {
    throw new AppError('VALIDATION_FAILED', "This file couldn't be read. Upload the .xlsx template.");
  });
  const missing = FIELDS.filter((f) => !sheet.headers.includes(PRODUCT_COLUMNS[f]));
  if (missing.length) {
    throw new AppError(
      'VALIDATION_FAILED',
      `The sheet is missing these columns: ${missing.map((f) => PRODUCT_COLUMNS[f]).join(', ')}. Use the template.`,
    );
  }
  if (sheet.rows.length > MAX_IMPORT_ROWS) {
    throw new AppError(
      'BUSINESS_RULE',
      `A file can hold at most ${MAX_IMPORT_ROWS.toLocaleString('en')} products.`,
    );
  }

  const { categories, units } = await lookups();
  const codesInFile = sheet.rows.map((r) => (r[PRODUCT_COLUMNS.code] ?? '').trim().toUpperCase());
  const existing = new Map(
    (
      await Product.find(
        { code: { $in: codesInFile } },
        { code: 1, unit: 1, stockQty: 1, damagedQty: 1 },
      ).lean()
    ).map((p) => [p.code, p]),
  );

  const errors: ImportError[] = [];
  const seen = new Map<string, number>();
  const valid: { fields: Fields; existingId: Types.ObjectId | null }[] = [];

  sheet.rows.forEach((raw, i) => {
    const row = i + 2; // the header is row 1
    const fail = (field: Field | null, message: string) =>
      errors.push({ row, column: field ? PRODUCT_COLUMNS[field] : null, message });
    const input = Object.fromEntries(FIELDS.map((f) => [f, raw[PRODUCT_COLUMNS[f]] ?? '']));
    const parsed = rowSchema.safeParse(input);
    if (!parsed.success) {
      const reported = new Set<Field | null>();
      for (const issue of parsed.error.issues) {
        const field = FIELDS.find((f) => f === issue.path[0]) ?? null;
        if (reported.has(field)) continue; // one message per cell
        reported.add(field);
        fail(field, issue.message);
      }
      return;
    }
    const p: ParsedRow = parsed.data;
    const before = errors.length;
    const firstRow = seen.get(p.code);
    if (firstRow !== undefined) fail('code', `Code ${p.code} is also on row ${firstRow}`);
    else seen.set(p.code, row);
    const category = categories.get(p.category.toLowerCase());
    if (!category) fail('category', `No active category "${p.category}". Add it first.`);
    const unit = units.get(p.unit.toLowerCase());
    if (!unit) fail('unit', `No active unit "${p.unit}". Add it first.`);
    if (unit && !unit.allowDecimals && !isWhole(p.minStock))
      fail('minStock', `${unit.shortName} is counted in whole numbers`);
    const current = existing.get(p.code);
    if (
      current &&
      unit &&
      !current.unit.equals(unit.id) &&
      (current.stockQty !== 0 || current.damagedQty !== 0)
    ) {
      fail('unit', "This product has stock, so its unit can't change");
    }
    if (errors.length > before || !category || !unit) return;
    valid.push({
      existingId: current?._id ?? null,
      fields: {
        code: p.code,
        name: p.name,
        nameLower: nameLowerOf(p.name),
        category,
        unit: unit.id,
        buyPrice: p.buyPrice,
        shopPrice: p.shopPrice,
        wholesalePrice: p.wholesalePrice,
        minStock: p.minStock,
      },
    });
  });

  const toUpdate = valid.filter((v) => v.existingId).length;
  const result: ProductImportResult = {
    committed: false,
    total: sheet.rows.length,
    toCreate: valid.length - toUpdate,
    toUpdate,
    errors,
  };
  if (!commit || errors.length > 0 || valid.length === 0) return result;

  const updates: AnyBulkWriteOperation<ProductDoc>[] = [];
  const inserts: Fields[] = [];
  for (const v of valid) {
    if (v.existingId)
      updates.push({ updateOne: { filter: { _id: v.existingId }, update: { $set: v.fields } } });
    else inserts.push(v.fields);
  }
  await withTx(async (session) => {
    if (updates.length) await Product.bulkWrite(updates, { session, ordered: true });
    if (inserts.length) await Product.insertMany(inserts, { session, ordered: true });
    await audit.record(
      {
        actor: actorId,
        action: 'IMPORT',
        entity: 'Product',
        after: { created: result.toCreate, updated: toUpdate },
      },
      session,
    );
  });
  return { ...result, committed: true };
}

// ---------- export ----------

export const EXPORT_COLUMNS: readonly SheetColumn[] = [
  { header: PRODUCT_COLUMNS.code, key: 'code', width: 16 },
  { header: PRODUCT_COLUMNS.name, key: 'name', width: 40 },
  { header: PRODUCT_COLUMNS.category, key: 'category', width: 20 },
  { header: PRODUCT_COLUMNS.unit, key: 'unit', width: 8 },
  { header: PRODUCT_COLUMNS.buyPrice, key: 'buyPrice', kind: 'money' },
  { header: PRODUCT_COLUMNS.shopPrice, key: 'shopPrice', kind: 'money' },
  { header: PRODUCT_COLUMNS.wholesalePrice, key: 'wholesalePrice', kind: 'money' },
  { header: PRODUCT_COLUMNS.minStock, key: 'minStock', kind: 'qty' },
  { header: 'Stock', key: 'stockQty', kind: 'qty' },
  { header: 'Active', key: 'active', width: 8 },
];

/** Every product, by code. The first eight columns re-import as they are. */
export async function* exportRows(): AsyncGenerator<SheetRow> {
  const [cats, units] = await Promise.all([
    Category.find({}, { name: 1 }).lean(),
    Unit.find({}, { shortName: 1 }).lean(),
  ]);
  const cat = new Map(cats.map((c) => [String(c._id), c.name]));
  const unit = new Map(units.map((u) => [String(u._id), u.shortName]));
  const cursor = Product.find({}, { nameLower: 0 }).sort({ code: 1 }).lean().cursor();
  for await (const p of cursor) {
    yield {
      code: p.code,
      name: p.name,
      category: cat.get(String(p.category)) ?? '',
      unit: unit.get(String(p.unit)) ?? '',
      buyPrice: fromPaisa(p.buyPrice),
      shopPrice: fromPaisa(p.shopPrice),
      wholesalePrice: fromPaisa(p.wholesalePrice),
      minStock: fromMilli(p.minStock),
      stockQty: fromMilli(p.stockQty),
      active: p.isActive ? 'Yes' : 'No',
    };
  }
}
