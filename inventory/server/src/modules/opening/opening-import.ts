/**
 * Opening stock from Excel (app-flow.md §4.1 step 6): Code, Quantity, Unit cost. A row replaces that
 * product's line; quantity 0 removes it. A code twice in one file → row error. Draft only.
 */
import mongoose from 'mongoose';
import { z } from 'zod';
import type { ImportResult } from '@shared/schemas/common';
import { OPENING_COLUMNS } from '@shared/schemas/opening';
import { costSchema, fromCost, fromMilli, qtySchema } from '@shared/units';
import { withTx } from '../../lib/db';
import { parseSheet, stripThousands } from '../../lib/excel/import-sheet';
import type { SheetColumn, SheetRow } from '../../lib/excel/workbook';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Product } from '../products/product.model';
import { isWhole } from '../products/products.service';
import { Unit } from '../units/unit.model';
import { OpeningStockLine } from './opening.model';
import { current } from './opening.service';
import { AppError } from '../../lib/errors';

const rowSchema = z.object({
  code: z.string().trim().toUpperCase().min(1, 'Enter the product code'),
  qty: z.preprocess(stripThousands, qtySchema),
  unitCost: z.preprocess(stripThousands, costSchema),
});

export async function importOpening(file: ArrayBuffer, commit: boolean, actor: Actor): Promise<ImportResult> {
  if ((await current()).status === 'LOCKED') {
    throw new AppError('OPENING_LOCKED', 'The opening balance is locked. Record a change with a reason instead.');
  }
  const sheet = await parseSheet(file, OPENING_COLUMNS, rowSchema, ['code', 'qty', 'unitCost']);
  const errors = [...sheet.errors];
  const products = await Product.find({ code: { $in: sheet.rows.map((r) => r.data.code) } }, { code: 1, unit: 1 }).lean();
  const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).lean();
  const productByCode = new Map(products.map((p) => [p.code, p]));
  const unitById = new Map(units.map((u) => [String(u._id), u]));

  const seen = new Map<string, number>();
  const ok = sheet.rows.flatMap(({ row, data }) => {
    const first = seen.get(data.code);
    if (first !== undefined) {
      errors.push({ row, column: OPENING_COLUMNS.code, message: `${data.code} is already on row ${String(first)}` });
      return [];
    }
    seen.set(data.code, row);
    const product = productByCode.get(data.code);
    if (!product) {
      errors.push({ row, column: OPENING_COLUMNS.code, message: `No product has the code ${data.code}` });
      return [];
    }
    const unit = unitById.get(String(product.unit));
    if (unit && !unit.allowDecimals && !isWhole(data.qty)) {
      errors.push({ row, column: OPENING_COLUMNS.qty, message: `${unit.shortName} is counted in whole numbers` });
      return [];
    }
    return [{ product: product._id, qty: data.qty, unitCost: data.unitCost }];
  });
  errors.sort((a, b) => a.row - b.row);

  const existing = new Set(
    (await OpeningStockLine.find({ product: { $in: ok.map((l) => l.product) } }, { product: 1 }).lean()).map((l) => String(l.product)),
  );
  const toUpdate = ok.filter((l) => existing.has(String(l.product))).length;
  const result: ImportResult = { committed: false, total: sheet.total, toCreate: ok.length - toUpdate, toUpdate, errors };
  if (!commit || errors.length > 0 || ok.length === 0) return result;

  await withTx(async (session) => {
    if ((await current(session)).status === 'LOCKED') throw new AppError('OPENING_LOCKED', 'The opening balance is locked.');
    const removed = ok.filter((l) => l.qty === 0).map((l) => l.product);
    if (removed.length) await OpeningStockLine.deleteMany({ product: { $in: removed } }, { session });
    const saved = ok.filter((l) => l.qty > 0);
    if (saved.length) {
      await OpeningStockLine.bulkWrite(
        saved.map((l) => ({
          updateOne: { filter: { product: new mongoose.Types.ObjectId(String(l.product)) }, update: { $set: { qty: l.qty, unitCost: l.unitCost } }, upsert: true },
        })),
        { session },
      );
    }
    await audit.record({ actor: actor.id, action: 'IMPORT', entity: 'OpeningBalance', after: { saved: saved.length, removed: removed.length } }, session);
  });
  return { ...result, committed: true };
}

export const OPENING_EXPORT_COLUMNS: readonly SheetColumn[] = [
  { header: OPENING_COLUMNS.code, key: 'code', width: 16 },
  { header: 'Product', key: 'name', width: 32 },
  { header: OPENING_COLUMNS.qty, key: 'qty', kind: 'qty' },
  { header: OPENING_COLUMNS.unitCost, key: 'unitCost', width: 14 },
];
/** The template is the import's own three columns. */
export const OPENING_TEMPLATE_COLUMNS: readonly SheetColumn[] = OPENING_EXPORT_COLUMNS.filter((c) => c.key !== 'name');

export async function* openingExportRows(): AsyncGenerator<SheetRow> {
  const lines = await OpeningStockLine.find({}, { product: 1, qty: 1, unitCost: 1 }).lean();
  const products = await Product.find({ _id: { $in: lines.map((l) => l.product) } }, { code: 1, name: 1 }).sort({ code: 1 }).lean();
  const lineByProduct = new Map(lines.map((l) => [String(l.product), l]));
  for (const p of products) {
    const l = lineByProduct.get(String(p._id));
    if (l) yield { code: p.code, name: p.name, qty: fromMilli(l.qty), unitCost: fromCost(l.unitCost) };
  }
}
