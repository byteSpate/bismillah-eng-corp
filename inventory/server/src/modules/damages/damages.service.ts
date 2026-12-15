/**
 * Damage (prd.md FR-A6-01/03, schema.md §7, trd.md §6.4 `/damages`, app-flow.md §4.7).
 *
 * Reporting moves the qty from the SALEABLE bucket to the DAMAGED bucket (two DAMAGE_OUT movements
 * at the average cost, snapshotted as `unitCost`). Admin then decides on all that is still held
 * (owner's choice 2026-12-13): write off (DAMAGE_WRITE_OFF out of DAMAGED; a loss in P&L) or
 * restore (DAMAGE_RESTORE: out of DAMAGED, back into SALEABLE at the same cost). Supplier returns
 * take held damage back later and raise `returnedQty`.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { costValue } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type { CreateDamageInput, DamageListItem, DamageListQuery, DamageReportQuery, DamageView, RestoreDamageInput, WriteOffDamageInput } from '@shared/schemas/damages';
import { QTY_SCALE, fromMilli, fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import type { DocRef } from '../../lib/doc-ref';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Product } from '../products/product.model';
import { isWhole, wholeQtyError } from '../products/products.service';
import * as stock from '../stock/stock.service';
import { Unit } from '../units/unit.model';
import { User } from '../users/user.model';
import { Damage, type DamageDoc } from './damage.model';

const ENTITY = 'Damage';
/** The printed report lists every matching row, up to this many. */
export const REPORT_ROW_LIMIT = 5000;
const fieldError = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);
const refOf = (d: { _id: Types.ObjectId; damageNo: string }): DocRef => ({ type: 'DAMAGE', id: d._id, no: d.damageNo });
const heldOf = (d: Pick<DamageDoc, 'qty' | 'returnedQty' | 'state'>): number => (d.state === 'HELD' ? d.qty - d.returnedQty : 0);

// ---------- report ----------
/** FR-A6-01: damage found in saleable stock (Showroom staff, Manager, Admin). */
export async function report(input: CreateDamageInput, actor: Actor): Promise<DamageView> {
  if (input.date > todayBizDate()) throw fieldError('date', 'Damage can’t be dated in the future');
  const id = await withTx(async (session) => {
    const product = await Product.findById(input.productId, { unit: 1 }).session(session).lean();
    if (!product) throw fieldError('productId', 'Pick a product');
    const unit = await Unit.findById(product.unit, { shortName: 1, allowDecimals: 1 }).session(session).lean();
    if (!unit?.allowDecimals && !isWhole(input.qty)) throw wholeQtyError('qty', unit ?? { shortName: 'This unit' });

    const _id = new mongoose.Types.ObjectId();
    const damageNo = await nextDocNumber('DMG', input.date.slice(0, 4), session);
    const ctx = { type: 'DAMAGE_OUT' as const, ref: refOf({ _id, damageNo }), date: input.date, note: input.reason, actor: actor.id };
    let unitCost: number;
    try {
      const [out] = await stock.stockOut([{ product: product._id, qty: input.qty }], ctx, session);
      unitCost = out?.unitCost ?? 0;
    } catch (err) {
      if (err instanceof AppError && err.code === 'INSUFFICIENT_STOCK') {
        throw new AppError('INSUFFICIENT_STOCK', err.message, (err.details ?? []).map((d) => ({ ...d, path: 'qty' })));
      }
      throw err;
    }
    await stock.stockIn([{ product: product._id, qty: input.qty, unitCost, bucket: 'DAMAGED' }], ctx, session);

    await Damage.create(
      [{ _id, damageNo, date: input.date, product: product._id, qty: input.qty, type: input.type, reason: input.reason, source: 'STOCK', unitCost, createdBy: actor.id }],
      { session },
    );
    await audit.record({ actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { damageNo, product: String(product._id), qty: input.qty, type: input.type } }, session);
    return _id;
  });
  return get(String(id));
}

// ---------- from exchanges ----------
export interface ExchangeDamageLine {
  product: Types.ObjectId;
  qty: number;
  unitCost: number;
  type: CreateDamageInput['type'];
}
/**
 * Faulty goods returned on an exchange (app-flow.md §4.5): one HELD record per line, at the cost
 * they left with on the sale. The exchange itself moves them into the DAMAGED bucket.
 */
export async function recordFromExchange(
  lines: readonly ExchangeDamageLine[],
  ctx: { exchange: Types.ObjectId; exchangeNo: string; date: string; reason: string | null; actor: string },
  session: ClientSession,
): Promise<Types.ObjectId[]> {
  const ids: Types.ObjectId[] = [];
  for (const l of lines) {
    const _id = new mongoose.Types.ObjectId();
    const damageNo = await nextDocNumber('DMG', ctx.date.slice(0, 4), session);
    const reason = ctx.reason ? `Returned faulty on ${ctx.exchangeNo}: ${ctx.reason}` : `Returned faulty on ${ctx.exchangeNo}`;
    await Damage.create(
      [{ _id, damageNo, date: ctx.date, product: l.product, qty: l.qty, type: l.type, reason, source: 'EXCHANGE', exchange: ctx.exchange, unitCost: l.unitCost, createdBy: ctx.actor }],
      { session },
    );
    ids.push(_id);
  }
  return ids;
}

/** Voiding an exchange voids its damage records, only while all of them are still held untouched. */
export async function voidForExchange(exchange: Types.ObjectId, session: ClientSession): Promise<void> {
  const rows = await Damage.find({ exchange, status: 'ACTIVE' }, { damageNo: 1, state: 1, returnedQty: 1 }).session(session).lean();
  const decided = rows.find((d) => d.state !== 'HELD' || d.returnedQty > 0);
  if (decided) throw new AppError('BUSINESS_RULE', `${decided.damageNo} from this exchange has already been dealt with, so the exchange can’t be voided.`);
  for (const d of rows) {
    const res = await Damage.updateOne({ _id: d._id, status: 'ACTIVE', state: 'HELD', returnedQty: 0 }, { $set: { status: 'VOIDED' } }, { session });
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', `${d.damageNo} was just changed by someone else. Reload and try again.`);
  }
}

// ---------- Admin decisions ----------
/**
 * Moves a HELD record to `state` once: the conditional update means two decisions on the same
 * record can't both go through.
 */
async function decide(
  id: string,
  state: 'WRITTEN_OFF' | 'RESTORED',
  note: string | null,
  actor: Actor,
  move: (d: DamageDoc & { _id: Types.ObjectId }, held: number, session: ClientSession) => Promise<void>,
): Promise<DamageView> {
  await withTx(async (session) => {
    const d = await Damage.findById(id).session(session).lean();
    if (!d || d.status !== 'ACTIVE') throw notFound('Damage record');
    const held = heldOf(d);
    if (held <= 0) throw new AppError('BUSINESS_RULE', 'Nothing of this damage is held any more.');
    const res = await Damage.updateOne(
      { _id: d._id, state: 'HELD', returnedQty: d.returnedQty },
      { $set: { state, decision: { by: new mongoose.Types.ObjectId(actor.id), at: new Date(), note } } },
      { session },
    );
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', 'This damage was just changed by someone else. Reload and try again.');
    await move(d, held, session);
    await audit.record({ actor: actor.id, action: 'UPDATE', entity: ENTITY, entityId: d._id, reason: note ?? undefined, before: { state: 'HELD' }, after: { state, qty: held } }, session);
  });
  return get(id);
}

/** Write off all that is still held: it leaves stock as a loss (P&L, M5). Admin. */
export async function writeOff(id: string, input: WriteOffDamageInput, actor: Actor): Promise<DamageView> {
  return decide(id, 'WRITTEN_OFF', input.reason, actor, async (d, held, session) => {
    const ctx = { type: 'DAMAGE_WRITE_OFF' as const, ref: refOf(d), date: todayBizDate(), note: input.reason, actor: actor.id };
    await stock.stockOut([{ product: d.product, qty: held, unitCost: d.unitCost, bucket: 'DAMAGED' }], ctx, session);
  });
}

/** Restore all that is still held: found OK, back into saleable stock at its cost. Admin. */
export async function restore(id: string, input: RestoreDamageInput, actor: Actor): Promise<DamageView> {
  return decide(id, 'RESTORED', input.note, actor, async (d, held, session) => {
    const ctx = { type: 'DAMAGE_RESTORE' as const, ref: refOf(d), date: todayBizDate(), note: input.note, actor: actor.id };
    await stock.stockOut([{ product: d.product, qty: held, unitCost: d.unitCost, bucket: 'DAMAGED' }], ctx, session);
    await stock.stockIn([{ product: d.product, qty: held, unitCost: d.unitCost }], ctx, session);
  });
}

// ---------- reading ----------
type DamageRow = DamageDoc & { _id: Types.ObjectId };
type ProductHead = { _id: Types.ObjectId; code: string; name: string; unit: Types.ObjectId };

async function filterOf(q: Omit<DamageReportQuery, 'q'> & { q?: string | undefined }): Promise<Record<string, unknown>> {
  const filter: Record<string, unknown> = { status: 'ACTIVE' };
  if (q.productId) filter.product = new mongoose.Types.ObjectId(q.productId);
  if (q.type) filter.type = q.type;
  if (q.state) filter.state = q.state;
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.q) {
    const text = escapeRegex(q.q);
    const products = await Product.find({ code: new RegExp(`^${text}`, 'i') }, { _id: 1 }).limit(50).lean();
    filter.$or = [{ damageNo: new RegExp(`^${text.toUpperCase()}`) }, { product: { $in: products.map((p) => p._id) } }];
  }
  return filter;
}

async function views(rows: readonly DamageRow[]): Promise<DamageView[]> {
  const products = await Product.find({ _id: { $in: rows.map((r) => r.product) } }, { code: 1, name: 1, unit: 1 }).lean<ProductHead[]>();
  const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).lean();
  const users = await User.find({ _id: { $in: rows.flatMap((r) => [r.createdBy, r.decision?.by].filter((u) => u)) } }, { name: 1 }).lean();
  const productOf = new Map(products.map((p) => [String(p._id), p]));
  const unitOf = new Map(units.map((u) => [String(u._id), u]));
  const nameOf = (u: Types.ObjectId | null | undefined): string | null => (u ? (users.find((x) => String(x._id) === String(u))?.name ?? null) : null);
  return rows.map((d) => {
    const p = productOf.get(String(d.product));
    const unit = p ? unitOf.get(String(p.unit)) : undefined;
    return {
      id: String(d._id),
      damageNo: d.damageNo,
      date: d.date,
      product: {
        id: String(d.product),
        code: p?.code ?? '?',
        name: p?.name ?? 'Unknown product',
        unit: { shortName: unit?.shortName ?? '', allowDecimals: unit?.allowDecimals ?? false },
      },
      type: d.type,
      qty: fromMilli(d.qty),
      heldQty: fromMilli(heldOf(d)),
      unitCost: fromPaisa(costValue(QTY_SCALE, d.unitCost)),
      value: fromPaisa(costValue(d.qty, d.unitCost)),
      reason: d.reason,
      source: d.source,
      state: d.state,
      createdBy: nameOf(d.createdBy),
      returnedQty: fromMilli(d.returnedQty),
      decision: d.decision ? { by: nameOf(d.decision.by) ?? 'Unknown', at: d.decision.at.toISOString(), note: d.decision.note } : null,
      createdAt: d.createdAt.toISOString(),
    };
  });
}

/** Damage records, newest first. `q` matches the start of the damage number or the product code. */
export async function list(q: DamageListQuery): Promise<{ rows: DamageListItem[]; total: number }> {
  const filter = await filterOf(q);
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    Damage.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Damage.countDocuments(filter),
  ]);
  return { rows: await views(rows), total };
}

/** Every matching record for the printed report, oldest first. */
export async function reportRows(q: DamageReportQuery): Promise<DamageView[]> {
  const filter = await filterOf(q);
  const total = await Damage.countDocuments(filter);
  if (total > REPORT_ROW_LIMIT) {
    throw new AppError('BUSINESS_RULE', `That is ${String(total)} damage records; the report takes up to ${String(REPORT_ROW_LIMIT)}. Narrow the dates.`);
  }
  return views(await Damage.find(filter).sort({ date: 1, createdAt: 1, _id: 1 }).lean());
}

export async function get(id: string): Promise<DamageView> {
  const d = await Damage.findById(id).lean();
  if (!d) throw notFound('Damage record');
  const [view] = await views([d]);
  if (!view) throw notFound('Damage record');
  return view;
}
