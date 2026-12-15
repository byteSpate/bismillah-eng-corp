/**
 * Supplier returns (prd.md FR-A6-02/03, schema.md §7 supplierReturns, trd.md §6.4 `/supplier-returns`,
 * app-flow.md §4.7). Manager or Admin sends held damage back to a supplier:
 * - Saving takes each line out of the DAMAGED bucket (SUPPLIER_RETURN at the damage record's cost)
 *   and raises the damage record's `returnedQty` (fully returned → RETURNED_TO_SUPPLIER).
 * - CREDIT lines are credited at once at our cost (owner's choice 2026-12-15): one SUPPLIER_CREDIT
 *   ledger debit, which lowers what we owe the supplier.
 * - REPLACE lines wait. Replacements received go into saleable stock (REPLACEMENT_IN at the same
 *   cost). Qty the supplier won't replace can be switched to credit at cost (owner's choice).
 * - Admin can void a return while no replacement has been received (owner's choice): the goods go
 *   back to held damage and the credit is reversed.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { costValue } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type { SupplierReturnState } from '@shared/enums';
import type {
  CreateSupplierReturnInput,
  SettleSupplierReturnInput,
  SupplierReturnListItem,
  SupplierReturnListQuery,
  SupplierReturnView,
  SupplierReturnVoidInput,
} from '@shared/schemas/supplier-returns';
import { QTY_SCALE, fromMilli, fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import type { DocRef } from '../../lib/doc-ref';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Damage } from '../damages/damage.model';
import * as ledger from '../ledger/ledger.service';
import { Product } from '../products/product.model';
import { isWhole, wholeQtyError } from '../products/products.service';
import * as stock from '../stock/stock.service';
import { Supplier } from '../suppliers/supplier.model';
import { Unit } from '../units/unit.model';
import { User } from '../users/user.model';
import { SupplierReturn, type SupplierReturnDoc, type SupplierReturnLine } from './supplier-return.model';

const ENTITY = 'SupplierReturn';
const fieldError = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);
const refOf = (r: { _id: Types.ObjectId; returnNo: string }): DocRef => ({ type: 'SUPPLIER_RETURN', id: r._id, no: r.returnNo });
const oid = (id: string | Types.ObjectId): Types.ObjectId => new mongoose.Types.ObjectId(String(id));

type LineCounts = Pick<SupplierReturnLine, 'qty' | 'resolution' | 'replacedQty' | 'creditedQty'>;
/** Replace qty neither received nor switched to credit. */
export const openQtyOf = (l: LineCounts): number => (l.resolution === 'REPLACE' ? l.qty - l.replacedQty - l.creditedQty : 0);

/** SETTLED: nothing open · PARTLY_SETTLED: some replace qty came or was credited · SENT: none yet. */
export function stateOf(lines: readonly LineCounts[]): SupplierReturnState {
  if (lines.every((l) => openQtyOf(l) === 0)) return 'SETTLED';
  return lines.some((l) => l.resolution === 'REPLACE' && l.replacedQty + l.creditedQty > 0) ? 'PARTLY_SETTLED' : 'SENT';
}

async function checkWhole(products: readonly Types.ObjectId[], qtyOf: (product: Types.ObjectId) => { qty: number; path: string }[], session: ClientSession): Promise<void> {
  const rows = await Product.find({ _id: { $in: products } }, { unit: 1 }).session(session).lean();
  const units = await Unit.find({ _id: { $in: rows.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).session(session).lean();
  for (const p of rows) {
    const unit = units.find((u) => String(u._id) === String(p.unit));
    if (unit?.allowDecimals) continue;
    const bad = qtyOf(p._id).find((x) => !isWhole(x.qty));
    if (bad) throw wholeQtyError(bad.path, unit ?? { shortName: 'This unit' });
  }
}

// ---------- create ----------
/** FR-A6-02: send held damage back to a supplier. Manager, Admin. */
export async function create(input: CreateSupplierReturnInput, actor: Actor): Promise<SupplierReturnView> {
  if (input.date > todayBizDate()) throw fieldError('date', 'A supplier return can’t be dated in the future');
  const id = await withTx(async (session) => {
    const supplier = await Supplier.findById(input.supplierId, { isActive: 1 }).session(session).lean();
    if (!supplier) throw fieldError('supplierId', 'Pick a supplier');
    if (!supplier.isActive) throw fieldError('supplierId', 'This supplier is inactive');

    const _id = new mongoose.Types.ObjectId();
    const returnNo = await nextDocNumber('SRN', input.date.slice(0, 4), session);
    const ref = refOf({ _id, returnNo });
    const lines: Omit<SupplierReturnLine, '_id'>[] = [];
    for (const [i, l] of input.lines.entries()) {
      const d = await Damage.findById(l.damageId).session(session).lean();
      if (!d || d.status !== 'ACTIVE') throw fieldError(`lines.${String(i)}.damageId`, 'This damage record is not there any more');
      if (d.state !== 'HELD') throw fieldError(`lines.${String(i)}.damageId`, `${d.damageNo} is no longer held`);
      if (input.date < d.date) throw fieldError('date', `The return can’t be dated before ${d.damageNo}`);
      const held = d.qty - d.returnedQty;
      if (l.qty > held) {
        throw new AppError('OVER_RETURN', 'That is more than is held.', [{ path: `lines.${String(i)}.qty`, message: `Only ${fromMilli(held)} of ${d.damageNo} held` }]);
      }
      const returnedQty = d.returnedQty + l.qty;
      const res = await Damage.updateOne(
        { _id: d._id, status: 'ACTIVE', state: 'HELD', returnedQty: d.returnedQty },
        { $set: { returnedQty, state: returnedQty === d.qty ? 'RETURNED_TO_SUPPLIER' : 'HELD' } },
        { session },
      );
      if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', `${d.damageNo} was just changed by someone else. Reload and try again.`);
      const creditAmount = l.resolution === 'CREDIT' ? costValue(l.qty, d.unitCost) : 0;
      lines.push({ damage: d._id, product: d.product, qty: l.qty, unitCost: d.unitCost, resolution: l.resolution, creditAmount, replacedQty: 0, creditedQty: 0 });
    }
    await checkWhole(
      lines.map((l) => l.product),
      (p) => lines.flatMap((l, i) => (String(l.product) === String(p) ? [{ qty: l.qty, path: `lines.${String(i)}.qty` }] : [])),
      session,
    );
    const ctx = { type: 'SUPPLIER_RETURN' as const, ref, date: input.date, note: input.note, actor: actor.id };
    await stock.stockOut(
      lines.map((l) => ({ product: l.product, qty: l.qty, unitCost: l.unitCost, bucket: 'DAMAGED' as const })),
      ctx,
      session,
    );
    const creditAmount = lines.reduce((sum, l) => sum + l.creditAmount, 0);
    if (creditAmount > 0) {
      await ledger.post(
        [{ partyType: 'SUPPLIER', party: supplier._id, kind: 'SUPPLIER_CREDIT', debit: creditAmount, date: input.date, ref, note: 'Credit for returned goods' }],
        session,
        actor.id,
      );
    }
    await SupplierReturn.create(
      [
        {
          _id,
          returnNo,
          supplier: supplier._id,
          date: input.date,
          lines,
          creditAmount,
          state: stateOf(lines),
          note: input.note,
          createdBy: actor.id,
        },
      ],
      { session },
    );
    await audit.record(
      { actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { returnNo, supplier: String(supplier._id), lines: lines.length, creditAmount } },
      session,
    );
    return _id;
  });
  return get(String(id));
}

// ---------- settling replace lines ----------
type ReturnRow = SupplierReturnDoc & { _id: Types.ObjectId };

/** Matches each input line to an open REPLACE line; drops 0 qty lines. */
function pickOpen(r: ReturnRow, input: SettleSupplierReturnInput): { line: SupplierReturnLine; qty: number; path: string }[] {
  const out: { line: SupplierReturnLine; qty: number; path: string }[] = [];
  for (const [i, x] of input.lines.entries()) {
    if (x.qty === 0) continue;
    const path = `lines.${String(i)}.qty`;
    const line = r.lines.find((l) => String(l.damage) === x.damageId);
    if (!line || line.resolution !== 'REPLACE') throw fieldError(`lines.${String(i)}.damageId`, 'This line is not waiting for a replacement');
    const open = openQtyOf(line);
    if (x.qty > open) throw new AppError('OVER_RETURN', 'That is more than is still open.', [{ path, message: `Only ${fromMilli(open)} still open` }]);
    out.push({ line, qty: x.qty, path });
  }
  return out;
}

async function settle(
  id: string,
  input: SettleSupplierReturnInput,
  actor: Actor,
  kind: 'REPLACEMENT' | 'CREDIT',
  apply: (r: ReturnRow, picked: { line: SupplierReturnLine; qty: number; amount: number }[], session: ClientSession) => Promise<void>,
): Promise<SupplierReturnView> {
  if (input.date > todayBizDate()) throw fieldError('date', 'This can’t be dated in the future');
  await withTx(async (session) => {
    const r = await SupplierReturn.findById(id).session(session).lean();
    if (!r) throw notFound('Supplier return');
    if (r.status !== 'ACTIVE') throw new AppError('BUSINESS_RULE', 'This supplier return is voided.');
    if (input.date < r.date) throw fieldError('date', `This can’t be dated before ${r.returnNo}`);
    const open = pickOpen(r, input);
    await checkWhole(
      open.map((o) => o.line.product),
      (p) => open.filter((o) => String(o.line.product) === String(p)).map((o) => ({ qty: o.qty, path: o.path })),
      session,
    );
    // Credit in parts adds up to the whole line's cost exactly: each part is the running total's value less what was credited before.
    const picked = open.map((o) => ({
      line: o.line,
      qty: o.qty,
      amount: kind === 'CREDIT' ? costValue(o.line.creditedQty + o.qty, o.line.unitCost) - costValue(o.line.creditedQty, o.line.unitCost) : 0,
    }));
    const lines = r.lines.map((l) => {
      const p = picked.find((x) => x.line._id.equals(l._id));
      if (!p) return l;
      return kind === 'REPLACEMENT'
        ? { ...l, replacedQty: l.replacedQty + p.qty }
        : { ...l, creditedQty: l.creditedQty + p.qty, creditAmount: l.creditAmount + p.amount };
    });
    const added = picked.reduce((sum, p) => sum + p.amount, 0);
    const settlement = {
      kind,
      date: input.date,
      lines: picked.map((p) => ({ damage: p.line.damage, qty: p.qty, amount: p.amount })),
      note: input.note,
      by: oid(actor.id),
      at: new Date(),
    };
    // Matching on updatedAt makes two settlements of the same return conflict instead of both counting the same open qty.
    const res = await SupplierReturn.updateOne(
      { _id: r._id, status: 'ACTIVE', updatedAt: r.updatedAt },
      { $set: { lines, state: stateOf(lines), creditAmount: r.creditAmount + added }, $push: { settlements: settlement } },
      { session },
    );
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', 'This supplier return was just changed by someone else. Reload and try again.');
    await apply(r, picked, session);
    await audit.record(
      {
        actor: actor.id,
        action: 'UPDATE',
        entity: ENTITY,
        entityId: r._id,
        reason: input.note ?? undefined,
        after: { [kind === 'REPLACEMENT' ? 'replaced' : 'credited']: picked.map((p) => ({ damage: String(p.line.damage), qty: p.qty, amount: p.amount })) },
      },
      session,
    );
  });
  return get(id);
}

/** Replacements arrived: into saleable stock at the returned goods' cost (app-flow.md §4.7 step 3). */
export async function receiveReplacements(id: string, input: SettleSupplierReturnInput, actor: Actor): Promise<SupplierReturnView> {
  return settle(id, input, actor, 'REPLACEMENT', async (r, picked, session) => {
    const ctx = { type: 'REPLACEMENT_IN' as const, ref: refOf(r), date: input.date, note: input.note, actor: actor.id };
    await stock.stockIn(
      picked.map((p) => ({ product: p.line.product, qty: p.qty, unitCost: p.line.unitCost })),
      ctx,
      session,
    );
  });
}

/** The supplier won't replace: the open qty becomes credit at cost (owner's choice 2026-12-15). */
export async function switchToCredit(id: string, input: SettleSupplierReturnInput, actor: Actor): Promise<SupplierReturnView> {
  return settle(id, input, actor, 'CREDIT', async (r, picked, session) => {
    const amount = picked.reduce((sum, p) => sum + p.amount, 0);
    if (amount === 0) return;
    await ledger.post(
      [{ partyType: 'SUPPLIER', party: r.supplier, kind: 'SUPPLIER_CREDIT', debit: amount, date: input.date, ref: refOf(r), note: 'Credit instead of replacement' }],
      session,
      actor.id,
    );
  });
}

// ---------- void ----------
/** Admin, while no replacement has been received (owner's choice 2026-12-15). */
export async function voidReturn(id: string, input: SupplierReturnVoidInput, actor: Actor): Promise<SupplierReturnView> {
  await withTx(async (session) => {
    const r = await SupplierReturn.findById(id).session(session).lean();
    if (!r) throw notFound('Supplier return');
    if (r.status === 'VOIDED') throw new AppError('BUSINESS_RULE', 'This supplier return is already voided.');
    if (r.lines.some((l) => l.replacedQty > 0)) {
      throw new AppError('BUSINESS_RULE', 'Replacements have been received on this return, so it can’t be voided.');
    }
    for (const l of r.lines) {
      const d = await Damage.findById(l.damage, { damageNo: 1, state: 1, status: 1, returnedQty: 1 }).session(session).lean();
      if (!d) throw notFound('Damage record');
      const res = await Damage.updateOne(
        { _id: d._id, status: 'ACTIVE', state: { $in: ['HELD', 'RETURNED_TO_SUPPLIER'] }, returnedQty: { $gte: l.qty } },
        { $inc: { returnedQty: -l.qty }, $set: { state: 'HELD' } },
        { session },
      );
      if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', `${d.damageNo} has since been written off or restored, so the return can’t be voided.`);
    }
    const date = todayBizDate();
    await stock.reverse({ type: 'SUPPLIER_RETURN', id: r._id }, { date, note: input.reason, actor: actor.id }, session);
    await ledger.reverse({ type: 'SUPPLIER_RETURN', id: r._id }, { date, note: input.reason }, session, actor.id);
    const voidInfo = { reason: input.reason, by: oid(actor.id), at: new Date() };
    const res = await SupplierReturn.updateOne({ _id: r._id, status: 'ACTIVE' }, { $set: { status: 'VOIDED', void: voidInfo } }, { session });
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', 'This supplier return is already voided.');
    await audit.record(
      { actor: actor.id, action: 'VOID', entity: ENTITY, entityId: r._id, reason: input.reason, before: { returnNo: r.returnNo, creditAmount: r.creditAmount } },
      session,
    );
  });
  return get(id);
}

// ---------- reading ----------
type SupplierHead = { _id: Types.ObjectId; code: string; name: string };

async function heads(rows: readonly ReturnRow[]) {
  const suppliers = await Supplier.find({ _id: { $in: rows.map((r) => r.supplier) } }, { code: 1, name: 1 }).lean<SupplierHead[]>();
  const userIds = rows.flatMap((r) => [r.createdBy, r.void?.by, ...r.settlements.map((s) => s.by)].filter((u) => u));
  const users = await User.find({ _id: { $in: userIds } }, { name: 1 }).lean();
  const supplierOf = new Map(suppliers.map((s) => [String(s._id), s]));
  const nameOf = (u: Types.ObjectId | null | undefined): string | null => (u ? (users.find((x) => String(x._id) === String(u))?.name ?? null) : null);
  return { supplierOf, nameOf };
}

function listItem(r: ReturnRow, h: Awaited<ReturnType<typeof heads>>): SupplierReturnListItem {
  const s = h.supplierOf.get(String(r.supplier));
  return {
    id: String(r._id),
    returnNo: r.returnNo,
    date: r.date,
    supplier: { id: String(r.supplier), code: s?.code ?? '?', name: s?.name ?? 'Unknown supplier' },
    value: fromPaisa(r.lines.reduce((sum, l) => sum + costValue(l.qty, l.unitCost), 0)),
    creditAmount: fromPaisa(r.creditAmount),
    openLines: r.lines.filter((l) => openQtyOf(l) > 0).length,
    state: r.state,
    status: r.status,
    createdBy: h.nameOf(r.createdBy),
  };
}

/** Supplier returns, newest first. `q` matches the start of the return number. */
export async function list(q: SupplierReturnListQuery): Promise<{ rows: SupplierReturnListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.supplierId) filter.supplier = oid(q.supplierId);
  if (q.state) filter.state = q.state;
  if (q.status) filter.status = q.status;
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.q) filter.returnNo = new RegExp(`^${escapeRegex(q.q.toUpperCase())}`);
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    SupplierReturn.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    SupplierReturn.countDocuments(filter),
  ]);
  const h = await heads(rows);
  return { rows: rows.map((r) => listItem(r, h)), total };
}

export async function get(id: string): Promise<SupplierReturnView> {
  const r = await SupplierReturn.findById(id).lean();
  if (!r) throw notFound('Supplier return');
  const h = await heads([r]);
  const damages = await Damage.find({ _id: { $in: r.lines.map((l) => l.damage) } }, { damageNo: 1, type: 1 }).lean();
  const products = await Product.find({ _id: { $in: r.lines.map((l) => l.product) } }, { code: 1, name: 1, unit: 1 }).lean();
  const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).lean();
  const damageOf = (d: Types.ObjectId) => damages.find((x) => x._id.equals(d));
  const productOf = (p: Types.ObjectId) => products.find((x) => x._id.equals(p));
  return {
    ...listItem(r, h),
    lines: r.lines.map((l) => {
      const d = damageOf(l.damage);
      const p = productOf(l.product);
      const unit = p ? units.find((u) => u._id.equals(p.unit)) : undefined;
      return {
        damage: { id: String(l.damage), damageNo: d?.damageNo ?? '?', type: d?.type ?? 'OTHER' },
        product: {
          id: String(l.product),
          code: p?.code ?? '?',
          name: p?.name ?? 'Unknown product',
          unit: { shortName: unit?.shortName ?? '', allowDecimals: unit?.allowDecimals ?? false },
        },
        qty: fromMilli(l.qty),
        unitCost: fromPaisa(costValue(QTY_SCALE, l.unitCost)),
        value: fromPaisa(costValue(l.qty, l.unitCost)),
        resolution: l.resolution,
        replacedQty: fromMilli(l.replacedQty),
        creditedQty: fromMilli(l.creditedQty),
        openQty: fromMilli(openQtyOf(l)),
        creditAmount: fromPaisa(l.creditAmount),
      };
    }),
    settlements: r.settlements.map((s) => ({
      kind: s.kind,
      date: s.date,
      lines: s.lines.map((x) => {
        const line = r.lines.find((l) => l.damage.equals(x.damage));
        return {
          damageNo: damageOf(x.damage)?.damageNo ?? '?',
          productCode: (line && productOf(line.product)?.code) ?? '?',
          qty: fromMilli(x.qty),
          amount: fromPaisa(x.amount),
        };
      }),
      note: s.note,
      by: h.nameOf(s.by),
      at: s.at.toISOString(),
    })),
    note: r.note,
    void: r.void ? { reason: r.void.reason, by: h.nameOf(r.void.by) ?? 'Unknown', at: r.void.at.toISOString() } : null,
    createdAt: r.createdAt.toISOString(),
  };
}
