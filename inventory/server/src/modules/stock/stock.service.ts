/**
 * StockService: the ONLY writer of Inventory stock (ai-rules.md, architecture.md §3).
 * Every call runs inside the caller's transaction (`session`), inserts one append-only movement per
 * line and updates the product counters. Valuation is the moving weighted average (trd.md §5.3):
 * IN updates `avgCost`; OUT uses the current `avgCost`.
 */
import type { ClientSession, Types } from 'mongoose';
import mongoose from 'mongoose';
import { movingAverageCost, revaluedAverageCost } from '@shared/calc';
import type { StockBucket, StockMovementType } from '@shared/enums';
import type { MovementListQuery, MovementView } from '@shared/schemas/stock';
import { fromCost, fromMilli } from '@shared/units';
import type { DocRef } from '../../lib/doc-ref';
import { refView } from '../../lib/doc-ref';
import { AppError, notFound } from '../../lib/errors';
import { pageWindow } from '../../lib/pagination';
import { Product } from '../products/product.model';
import { User } from '../users/user.model';
import { StockMovement, type StockMovementDoc } from './stock-movement.model';

type Id = Types.ObjectId | string;

export interface StockInLine {
  product: Id;
  /** Positive milli-units. */
  qty: number;
  /** Cost (paisa × 100) per unit; for SALEABLE it feeds the moving average. */
  unitCost: number;
  bucket?: StockBucket;
}
export interface StockOutLine {
  product: Id;
  /** Positive milli-units. */
  qty: number;
  /** Defaults to the product's current `avgCost`. */
  unitCost?: number;
  bucket?: StockBucket;
}
export interface MoveContext {
  type: StockMovementType;
  ref: DocRef;
  date: string;
  note?: string | null;
  actor?: Id | null;
}

const COUNTER: Record<StockBucket, 'stockQty' | 'damagedQty'> = { SALEABLE: 'stockQty', DAMAGED: 'damagedQty' };

function assertQty(qty: number): void {
  if (!Number.isSafeInteger(qty) || qty <= 0) throw new RangeError('a stock line needs a positive whole milli-unit quantity');
}
const byProductId = <L extends { product: Id }>(lines: readonly L[]): L[] =>
  [...lines].sort((a, b) => String(a.product).localeCompare(String(b.product)));

async function record(
  ctx: MoveContext,
  line: { product: Id; bucket: StockBucket; qty: number; unitCost: number; balanceAfter: number },
  session: ClientSession,
): Promise<StockMovementDoc> {
  const [doc] = await StockMovement.create(
    [
      {
        product: line.product,
        type: ctx.type,
        bucket: line.bucket,
        qty: line.qty,
        unitCost: line.unitCost,
        balanceAfter: line.balanceAfter,
        date: ctx.date,
        ref: ctx.ref,
        note: ctx.note ?? null,
        createdBy: ctx.actor ?? null,
      },
    ],
    { session },
  );
  if (!doc) throw new Error('stock movement was not saved');
  return doc.toObject();
}

/** Stock in. SALEABLE lines move `avgCost` to the new weighted average. Lines run in product `_id` order. */
export async function stockIn(lines: readonly StockInLine[], ctx: MoveContext, session: ClientSession): Promise<StockMovementDoc[]> {
  const out: StockMovementDoc[] = [];
  for (const line of byProductId(lines)) {
    assertQty(line.qty);
    if (!Number.isSafeInteger(line.unitCost) || line.unitCost < 0) throw new RangeError('unit cost must be a whole Cost ≥ 0');
    const bucket = line.bucket ?? 'SALEABLE';
    const product = await Product.findById(line.product, { stockQty: 1, damagedQty: 1, avgCost: 1 }).session(session).lean();
    if (!product) throw notFound('Product');
    const update =
      bucket === 'SALEABLE'
        ? { $inc: { stockQty: line.qty }, $set: { avgCost: movingAverageCost(product.stockQty, product.avgCost, line.qty, line.unitCost) } }
        : { $inc: { damagedQty: line.qty } };
    // The snapshot read above plus this write makes a concurrent writer of the same product conflict and retry.
    const after = await Product.findOneAndUpdate({ _id: product._id }, update, { session, returnDocument: 'after', lean: true });
    if (!after) throw notFound('Product');
    out.push(await record(ctx, { product: product._id, bucket, qty: line.qty, unitCost: line.unitCost, balanceAfter: after[COUNTER[bucket]] }, session));
  }
  return out;
}

/**
 * Stock out with the conditional update (schema.md §12 rule 2): a line that would go below zero
 * aborts the whole transaction with INSUFFICIENT_STOCK. Lines run in product `_id` order.
 */
export async function stockOut(lines: readonly StockOutLine[], ctx: MoveContext, session: ClientSession): Promise<StockMovementDoc[]> {
  const out: StockMovementDoc[] = [];
  for (const line of byProductId(lines)) {
    assertQty(line.qty);
    const bucket = line.bucket ?? 'SALEABLE';
    const field = COUNTER[bucket];
    const after = await Product.findOneAndUpdate(
      { _id: line.product, [field]: { $gte: line.qty } },
      { $inc: { [field]: -line.qty } },
      { session, returnDocument: 'after', lean: true },
    );
    if (!after) {
      const product = await Product.findById(line.product, { code: 1, name: 1, stockQty: 1, damagedQty: 1 }).session(session).lean();
      if (!product) throw notFound('Product');
      const available = product[field];
      throw new AppError('INSUFFICIENT_STOCK', `Not enough stock of ${product.code} ${product.name}.`, [
        {
          path: String(product._id),
          message: `Only ${fromMilli(available)} in ${bucket === 'SALEABLE' ? 'stock' : 'damaged stock'}; ${fromMilli(line.qty)} needed.`,
          productId: String(product._id),
          available: fromMilli(available),
          requested: fromMilli(line.qty),
        },
      ]);
    }
    const unitCost = line.unitCost ?? after.avgCost;
    out.push(await record(ctx, { product: after._id, bucket, qty: -line.qty, unitCost, balanceAfter: after[field] }, session));
  }
  return out;
}

/**
 * Voids a document's stock effect: writes a VOID_REVERSAL for each of its movements (an out for each
 * in, an in at the original cost for each out). Fails if it was already reversed, or if stock it
 * brought in has since gone out.
 */
export async function reverse(
  ref: Pick<DocRef, 'type' | 'id'>,
  ctx: Omit<MoveContext, 'type' | 'ref'>,
  session: ClientSession,
): Promise<StockMovementDoc[]> {
  const movements = await StockMovement.find({ 'ref.type': ref.type, 'ref.id': ref.id }).session(session).lean();
  if (movements.some((m) => m.type === 'VOID_REVERSAL')) throw new AppError('BUSINESS_RULE', 'This document is already voided.');
  const first = movements[0];
  if (!first) return [];
  const voidCtx: MoveContext = { ...ctx, type: 'VOID_REVERSAL', ref: first.ref };
  const ins = movements.filter((m) => m.qty > 0);
  const outs = movements.filter((m) => m.qty < 0);
  const undoneIns = await stockOut(
    ins.map((m) => ({ product: m.product, qty: m.qty, unitCost: m.unitCost, bucket: m.bucket })),
    voidCtx,
    session,
  );
  const undoneOuts = await stockIn(
    outs.map((m) => ({ product: m.product, qty: -m.qty, unitCost: m.unitCost, bucket: m.bucket })),
    voidCtx,
    session,
  );
  return [...undoneIns, ...undoneOuts];
}

/**
 * Corrects the unit cost of `qty` units already received (an opening line after lock): the value
 * difference moves `avgCost` of the stock on hand (calc `revaluedAverageCost`). No movement: the
 * quantity doesn't change; the caller audits it. Returns the average before and after.
 */
export async function revalue(
  product: Id,
  change: { qty: number; oldCost: number; newCost: number },
  session: ClientSession,
): Promise<{ before: number; after: number }> {
  const p = await Product.findById(product, { stockQty: 1, avgCost: 1 }).session(session).lean();
  if (!p) throw notFound('Product');
  const after = revaluedAverageCost(p.stockQty, p.avgCost, change.qty, change.oldCost, change.newCost);
  if (after !== p.avgCost) await Product.updateOne({ _id: p._id }, { $set: { avgCost: after } }, { session });
  return { before: p.avgCost, after };
}

// ---------- reading ----------
export function toView(m: StockMovementDoc & { _id: Types.ObjectId }, by: string | null = null): MovementView {
  const qty = fromMilli(Math.abs(m.qty));
  return {
    id: String(m._id),
    date: m.date,
    type: m.type,
    bucket: m.bucket,
    qty: m.qty > 0 ? `+${qty}` : `-${qty}`,
    unitCost: fromCost(m.unitCost),
    balanceAfter: fromMilli(m.balanceAfter),
    ref: refView(m.ref),
    note: m.note,
    by,
    createdAt: m.createdAt.toISOString(),
  };
}

/** A product's stock history, newest first (FR-A7-02). */
export async function history(productId: string, q: MovementListQuery): Promise<{ rows: MovementView[]; total: number }> {
  if (!(await Product.exists({ _id: productId }))) throw notFound('Product');
  const filter: Record<string, unknown> = { product: new mongoose.Types.ObjectId(productId) };
  if (q.type) filter.type = q.type;
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    StockMovement.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    StockMovement.countDocuments(filter),
  ]);
  const users = await User.find({ _id: { $in: rows.flatMap((r) => (r.createdBy ? [r.createdBy] : [])) } }, { name: 1 }).lean();
  const nameById = new Map(users.map((u) => [String(u._id), u.name]));
  return { rows: rows.map((r) => toView(r, r.createdBy ? (nameById.get(String(r.createdBy)) ?? null) : null)), total };
}

export interface StockDrift {
  productId: string;
  code: string;
  bucket: StockBucket;
  counter: number;
  movements: number;
}

/** schema.md §12 rule 1: each product counter equals the sum of its movements. Returns every mismatch. */
export async function findDrift(): Promise<StockDrift[]> {
  const sums = await StockMovement.aggregate<{ _id: { product: Types.ObjectId; bucket: StockBucket }; qty: number }>([
    { $group: { _id: { product: '$product', bucket: '$bucket' }, qty: { $sum: '$qty' } } },
  ]);
  const sumOf = new Map(sums.map((s) => [`${String(s._id.product)}:${s._id.bucket}`, s.qty]));
  const drift: StockDrift[] = [];
  for await (const p of Product.find({}, { code: 1, stockQty: 1, damagedQty: 1 }).lean().cursor()) {
    for (const bucket of ['SALEABLE', 'DAMAGED'] as const) {
      const counter = p[COUNTER[bucket]];
      const movements = sumOf.get(`${String(p._id)}:${bucket}`) ?? 0;
      if (counter !== movements) drift.push({ productId: String(p._id), code: p.code, bucket, counter, movements });
    }
  }
  return drift;
}
