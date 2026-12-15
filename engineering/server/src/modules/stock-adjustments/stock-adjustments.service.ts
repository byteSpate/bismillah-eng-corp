/**
 * Stock adjustment after a physical count (prd.md FR-A7-03, app-flow.md §4.8, schema.md §2).
 * One transaction: for each line the stock now on hand is the system qty; counted − system is the
 * difference, posted as an ADJUSTMENT movement (in or out) through StockService with the reason as
 * its note. Both directions use the current `avgCost` (trd.md §5.3: OUT at avgCost; a found unit
 * comes in at avgCost too, so the average is unchanged). Lines that match post nothing but stay on
 * the count. Not edited or voided: a wrong count is corrected by another count.
 */
import mongoose, { type Types } from 'mongoose';
import type {
  CreateStockAdjustmentInput,
  StockAdjustmentListItem,
  StockAdjustmentListQuery,
  StockAdjustmentView,
} from '@shared/schemas/adjustments';
import { fromMilli } from '@shared/units';
import { withTx } from '../../lib/db';
import type { DocRef } from '../../lib/doc-ref';
import { notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Product } from '../products/product.model';
import { isWhole, wholeQtyError } from '../products/products.service';
import * as stock from '../stock/stock.service';
import { Unit } from '../units/unit.model';
import { User } from '../users/user.model';
import { StockAdjustment, type StockAdjustmentDoc, type StockAdjustmentLine } from './stock-adjustment.model';

const ENTITY = 'StockAdjustment';
const signed = (milli: number): string => (milli > 0 ? `+${fromMilli(milli)}` : milli < 0 ? `-${fromMilli(-milli)}` : fromMilli(0));

/** FR-A7-03: saves a count; each difference moves stock to the counted quantity. */
export async function create(input: CreateStockAdjustmentInput, actor: Actor): Promise<StockAdjustmentView> {
  const id = await withTx(async (session) => {
    const ids = input.lines.map((l) => new mongoose.Types.ObjectId(l.productId));
    const products = await Product.find({ _id: { $in: ids } }, { code: 1, unit: 1, stockQty: 1, avgCost: 1 }).session(session).lean();
    const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).session(session).lean();
    const productById = new Map(products.map((p) => [String(p._id), p]));
    const unitById = new Map(units.map((u) => [String(u._id), u]));

    const lines: StockAdjustmentLine[] = input.lines.map((l, i) => {
      const p = productById.get(l.productId);
      if (!p) throw notFound('Product');
      const unit = unitById.get(String(p.unit));
      if (unit && !unit.allowDecimals && !isWhole(l.countedQty)) throw wholeQtyError(`lines.${String(i)}.countedQty`, unit);
      return { product: p._id, systemQty: p.stockQty, countedQty: l.countedQty, diffQty: l.countedQty - p.stockQty };
    });

    const _id = new mongoose.Types.ObjectId();
    const adjNo = await nextDocNumber('EADJ', input.date.slice(0, 4), session);
    await StockAdjustment.create([{ _id, adjNo, date: input.date, reason: input.reason, lines, createdBy: actor.id }], { session });

    const ctx = { type: 'ADJUSTMENT' as const, ref: { type: 'STOCK_ADJUSTMENT', id: _id, no: adjNo } satisfies DocRef, date: input.date, note: input.reason, actor: actor.id };
    const ins = lines.filter((l) => l.diffQty > 0);
    const outs = lines.filter((l) => l.diffQty < 0);
    if (ins.length) {
      await stock.stockIn(ins.map((l) => ({ product: l.product, qty: l.diffQty, unitCost: productById.get(String(l.product))?.avgCost ?? 0 })), ctx, session);
    }
    if (outs.length) {
      // The conditional stock-out also catches a sale that slipped in after the read above.
      await stock.stockOut(outs.map((l) => ({ product: l.product, qty: -l.diffQty })), ctx, session);
    }
    // Lines that match write nothing to stock; touch them so a sale committed meanwhile conflicts
    // with this transaction (withTx retries it against the new stock) instead of being missed.
    const same = lines.filter((l) => l.diffQty === 0);
    if (same.length) await Product.updateMany({ _id: { $in: same.map((l) => l.product) } }, { $currentDate: { updatedAt: true } }, { session });

    await audit.record(
      { actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, reason: input.reason, after: { adjNo, lines: lines.length, changed: ins.length + outs.length } },
      session,
    );
    return _id;
  });
  return get(String(id));
}

type Row = StockAdjustmentDoc & { _id: Types.ObjectId };
function listItem(a: Row, createdBy: string | null): StockAdjustmentListItem {
  return {
    id: String(a._id),
    adjNo: a.adjNo,
    date: a.date,
    reason: a.reason,
    lineCount: a.lines.length,
    changedCount: a.lines.filter((l) => l.diffQty !== 0).length,
    status: a.status,
    createdBy,
  };
}

async function namesOf(ids: readonly (Types.ObjectId | null)[]): Promise<Map<string, string>> {
  const users = await User.find({ _id: { $in: ids.filter((u) => u) } }, { name: 1 }).lean();
  return new Map(users.map((u) => [String(u._id), u.name]));
}

/** Newest first. `q` matches the start of the adjustment number. */
export async function list(q: StockAdjustmentListQuery): Promise<{ rows: StockAdjustmentListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.q) filter.adjNo = new RegExp(`^${escapeRegex(q.q.toUpperCase())}`);
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    StockAdjustment.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    StockAdjustment.countDocuments(filter),
  ]);
  const names = await namesOf(rows.map((r) => r.createdBy));
  return { rows: rows.map((r) => listItem(r, r.createdBy ? (names.get(String(r.createdBy)) ?? null) : null)), total };
}

export async function get(id: string): Promise<StockAdjustmentView> {
  const a = await StockAdjustment.findById(id).lean();
  if (!a) throw notFound('Stock adjustment');
  const products = await Product.find({ _id: { $in: a.lines.map((l) => l.product) } }, { code: 1, name: 1, unit: 1 }).lean();
  const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).lean();
  const unitById = new Map(units.map((u) => [String(u._id), { shortName: u.shortName, allowDecimals: u.allowDecimals }]));
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const names = await namesOf([a.createdBy]);
  return {
    ...listItem(a, a.createdBy ? (names.get(String(a.createdBy)) ?? null) : null),
    lines: a.lines.map((l) => {
      const p = productById.get(String(l.product));
      return {
        product: p
          ? { id: String(p._id), code: p.code, name: p.name, unit: unitById.get(String(p.unit)) ?? { shortName: '', allowDecimals: true } }
          : { id: String(l.product), code: '?', name: 'Unknown product', unit: { shortName: '', allowDecimals: true } },
        systemQty: fromMilli(l.systemQty),
        countedQty: fromMilli(l.countedQty),
        diffQty: signed(l.diffQty),
      };
    }),
    createdAt: a.createdAt.toISOString(),
  };
}
