/**
 * Engineering opening balance (prd.md FR-B8-02, app-flow.md §5.0, schema.md §2, "as in Inventory").
 * Draft: stock lines are edited freely and parties carry `openingDue` / `openingPayable`.
 * Lock: one transaction posts an OPENING stock movement per line and an OPENING ledger entry per
 * party with a due. After lock, `change()` is the only way in: it needs a reason, is audited, and
 * posts OPENING_ADJ through StockService / LedgerService.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { costValue } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type { OpeningChangeInput, OpeningLineListQuery, OpeningLineView, OpeningView, PutOpeningLinesInput } from '@shared/schemas/opening';
import { fromCost, fromMilli, fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import type { DocRef } from '../../lib/doc-ref';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Customer } from '../customers/customer.model';
import * as ledger from '../ledger/ledger.service';
import { openingPaidOf } from '../payments/payments.service';
import { Product } from '../products/product.model';
import { isWhole, wholeQtyError } from '../products/products.service';
import * as stock from '../stock/stock.service';
import { Supplier } from '../suppliers/supplier.model';
import { Unit } from '../units/unit.model';
import { User } from '../users/user.model';
import { OpeningBalance, OpeningStockLine, type OpeningBalanceDoc } from './opening.model';

const ENTITY = 'OpeningBalance';
const LOCKED_MESSAGE = 'The opening balance is locked. Record a change with a reason instead.';
const notLockedYet = (): AppError =>
  new AppError('BUSINESS_RULE', 'The opening balance is still a draft: edit it directly. Changes with a reason are for after Lock.');

/** The single opening document, created as a draft dated today on first use. */
export async function current(session?: ClientSession): Promise<OpeningBalanceDoc> {
  const doc = await OpeningBalance.findOneAndUpdate(
    { _id: 'singleton' },
    { $setOnInsert: { status: 'DRAFT', asOfDate: todayBizDate() } },
    { upsert: true, returnDocument: 'after', lean: true, session: session ?? null },
  );
  if (!doc) throw new Error('opening balance was not created');
  return doc;
}

export async function isLocked(session?: ClientSession): Promise<boolean> {
  return (await current(session)).status === 'LOCKED';
}

async function assertDraft(session?: ClientSession): Promise<OpeningBalanceDoc> {
  const doc = await current(session);
  if (doc.status === 'LOCKED') throw new AppError('OPENING_LOCKED', LOCKED_MESSAGE);
  return doc;
}

/** Customers and suppliers services call this before saving an opening due. */
export async function assertOpeningDueEditable(changed: boolean, session?: ClientSession): Promise<void> {
  if (changed && (await isLocked(session))) {
    throw new AppError('OPENING_LOCKED', 'The opening balance is locked. Change an opening due from Opening balance, with a reason.');
  }
}

// ---------- reading ----------
export async function view(): Promise<OpeningView> {
  const doc = await current();
  const [lines, dues, payables, lockedBy] = await Promise.all([
    OpeningStockLine.find({}, { qty: 1, unitCost: 1 }).lean(),
    Customer.aggregate<{ n: number; sum: number }>([
      { $match: { openingDue: { $gt: 0 } } },
      { $group: { _id: null, n: { $sum: 1 }, sum: { $sum: '$openingDue' } } },
    ]),
    Supplier.aggregate<{ n: number; sum: number }>([
      { $match: { openingPayable: { $gt: 0 } } },
      { $group: { _id: null, n: { $sum: 1 }, sum: { $sum: '$openingPayable' } } },
    ]),
    doc.lockedBy ? User.findById(doc.lockedBy, { name: 1 }).lean() : null,
  ]);
  return {
    status: doc.status,
    asOfDate: doc.asOfDate,
    lockedAt: doc.lockedAt?.toISOString() ?? null,
    lockedBy: lockedBy ? { id: String(lockedBy._id), name: lockedBy.name } : null,
    stockLines: lines.length,
    stockValue: fromPaisa(lines.reduce((sum, l) => sum + costValue(l.qty, l.unitCost), 0)),
    customersWithDue: dues[0]?.n ?? 0,
    customerDues: fromPaisa(dues[0]?.sum ?? 0),
    suppliersWithPayable: payables[0]?.n ?? 0,
    supplierPayables: fromPaisa(payables[0]?.sum ?? 0),
  };
}

interface LineRow {
  _id: Types.ObjectId;
  qty: number;
  unitCost: number;
  product: { _id: Types.ObjectId; code: string; name: string; unit: { shortName: string; allowDecimals: boolean } };
}

function lineView(l: LineRow): OpeningLineView {
  return {
    id: String(l._id),
    product: {
      id: String(l.product._id),
      code: l.product.code,
      name: l.product.name,
      unit: { shortName: l.product.unit.shortName, allowDecimals: l.product.unit.allowDecimals },
    },
    qty: fromMilli(l.qty),
    unitCost: fromCost(l.unitCost),
    value: fromPaisa(costValue(l.qty, l.unitCost)),
  };
}

/** Lines by product code; `q` matches the start of the code or any part of the name. */
export async function listLines(q: OpeningLineListQuery): Promise<{ rows: OpeningLineView[]; total: number }> {
  const match: Record<string, unknown> = {};
  if (q.q) {
    match.$or = [
      { 'product.code': new RegExp(`^${escapeRegex(q.q.toUpperCase())}`) },
      { 'product.nameLower': new RegExp(escapeRegex(q.q.toLowerCase())) },
    ];
  }
  const { skip, limit } = pageWindow(q);
  const [result] = await OpeningStockLine.aggregate<{ rows: LineRow[]; total: { n: number }[] }>([
    { $lookup: { from: 'products', localField: 'product', foreignField: '_id', as: 'product' } },
    { $unwind: '$product' },
    { $match: match },
    { $sort: { 'product.code': 1 } },
    {
      $facet: {
        rows: [
          { $skip: skip },
          { $limit: limit },
          { $lookup: { from: 'units', localField: 'product.unit', foreignField: '_id', as: 'unit' } },
          { $unwind: '$unit' },
          {
            $project: {
              qty: 1,
              unitCost: 1,
              product: { _id: '$product._id', code: '$product.code', name: '$product.name', unit: { shortName: '$unit.shortName', allowDecimals: '$unit.allowDecimals' } },
            },
          },
        ],
        total: [{ $count: 'n' }],
      },
    },
  ]);
  return { rows: (result?.rows ?? []).map(lineView), total: result?.total[0]?.n ?? 0 };
}

// ---------- draft ----------
export async function updateDate(asOfDate: string, actor: Actor): Promise<OpeningView> {
  await withTx(async (session) => {
    const doc = await assertDraft(session);
    await OpeningBalance.updateOne({ _id: 'singleton' }, { $set: { asOfDate } }, { session });
    await audit.record({ actor: actor.id, action: 'UPDATE', entity: ENTITY, before: { asOfDate: doc.asOfDate }, after: { asOfDate } }, session);
  });
  return view();
}

/** Products by id with their unit's allowDecimals, for checking quantities. */
async function productsWithUnits(ids: readonly string[], session?: ClientSession) {
  const products = await Product.find({ _id: { $in: ids } }, { code: 1, unit: 1 }).session(session ?? null).lean();
  const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).session(session ?? null).lean();
  const unitById = new Map(units.map((u) => [String(u._id), u]));
  return new Map(
    products.flatMap((p) => {
      const unit = unitById.get(String(p.unit));
      return unit ? [[String(p._id), { _id: p._id, code: p.code, unit }] as const] : [];
    }),
  );
}

/** Saves each line (quantity 0 removes it). Draft only. */
export async function putLines(input: PutOpeningLinesInput, actor: Actor): Promise<{ saved: number; removed: number }> {
  return withTx(async (session) => {
    await assertDraft(session);
    const products = await productsWithUnits(input.lines.map((l) => l.productId), session);
    input.lines.forEach((l, i) => {
      const p = products.get(l.productId);
      if (!p) throw notFound('Product');
      if (!p.unit.allowDecimals && !isWhole(l.qty)) throw wholeQtyError(`lines.${String(i)}.qty`, p.unit);
    });
    const removed = input.lines.filter((l) => l.qty === 0);
    const saved = input.lines.filter((l) => l.qty > 0);
    if (removed.length) await OpeningStockLine.deleteMany({ product: { $in: removed.map((l) => l.productId) } }, { session });
    if (saved.length) {
      await OpeningStockLine.bulkWrite(
        saved.map((l) => ({
          updateOne: { filter: { product: new mongoose.Types.ObjectId(l.productId) }, update: { $set: { qty: l.qty, unitCost: l.unitCost } }, upsert: true },
        })),
        { session },
      );
    }
    await audit.record({ actor: actor.id, action: 'UPDATE', entity: ENTITY, after: { linesSaved: saved.length, linesRemoved: removed.length } }, session);
    return { saved: saved.length, removed: removed.length };
  });
}

// ---------- lock ----------
/** Posts every stock line and opening due, and locks. At least one stock line; only once. */
export async function lock(actor: Actor): Promise<OpeningView> {
  await withTx(async (session) => {
    const doc = await assertDraft(session);
    const lines = await OpeningStockLine.find({}, { product: 1, qty: 1, unitCost: 1 }).session(session).lean();
    if (lines.length === 0) throw new AppError('BUSINESS_RULE', 'Add at least one opening stock line before locking.');

    const ref: DocRef = { type: 'OPENING', id: new mongoose.Types.ObjectId(), no: 'OPENING' };
    const date = doc.asOfDate;
    await stock.stockIn(
      lines.map((l) => ({ product: l.product, qty: l.qty, unitCost: l.unitCost })),
      { type: 'OPENING', ref, date, actor: actor.id },
      session,
    );
    const [customers, suppliers] = await Promise.all([
      Customer.find({ openingDue: { $gt: 0 } }, { openingDue: 1 }).session(session).lean(),
      Supplier.find({ openingPayable: { $gt: 0 } }, { openingPayable: 1 }).session(session).lean(),
    ]);
    await ledger.post(
      [
        ...customers.map((c) => ({ partyType: 'CUSTOMER' as const, party: c._id, kind: 'OPENING' as const, debit: c.openingDue, date, ref })),
        ...suppliers.map((s) => ({ partyType: 'SUPPLIER' as const, party: s._id, kind: 'OPENING' as const, credit: s.openingPayable, date, ref })),
      ],
      session,
      actor.id,
    );
    // Conditional, so two Admins locking at once can't both post.
    const locked = await OpeningBalance.updateOne(
      { _id: 'singleton', status: 'DRAFT' },
      { $set: { status: 'LOCKED', lockedAt: new Date(), lockedBy: actor.id } },
      { session },
    );
    if (locked.modifiedCount !== 1) throw new AppError('OPENING_LOCKED', LOCKED_MESSAGE);
    await audit.record(
      { actor: actor.id, action: 'LOCK', entity: ENTITY, after: { asOfDate: date, stockLines: lines.length, customers: customers.length, suppliers: suppliers.length } },
      session,
    );
  });
  return view();
}

// ---------- changes after lock ----------
const nothingChanged = (): AppError => new AppError('BUSINESS_RULE', 'That is the value already recorded: nothing to change.');

/**
 * A change after lock, with a reason. Stock: a cost correction re-values what is on hand (as in
 * Inventory, owner's choice 2026-12-10), then the quantity difference posts an OPENING_ADJ movement.
 * Dues: the difference posts an OPENING_ADJ ledger entry. Every change is audited (CORRECT).
 */
export async function change(input: OpeningChangeInput, actor: Actor): Promise<OpeningView> {
  await withTx(async (session) => {
    if (!(await isLocked(session))) throw notLockedYet();
    const ref: DocRef = { type: 'OPENING_CHANGE', id: new mongoose.Types.ObjectId(), no: 'OPENING' };
    const date = todayBizDate();
    const ctx = { ref, date, note: input.reason, actor: actor.id };

    if (input.target === 'CUSTOMER') {
      const customer = await Customer.findById(input.customerId, { code: 1, openingDue: 1 }).session(session).lean();
      if (!customer) throw notFound('Customer');
      const diff = input.amount - customer.openingDue;
      if (diff === 0) throw nothingChanged();
      await ledger.post([{ partyType: 'CUSTOMER', party: customer._id, kind: 'OPENING_ADJ', ...(diff > 0 ? { debit: diff } : { credit: -diff }), date, ref, note: input.reason }], session, actor.id);
      await Customer.updateOne({ _id: customer._id }, { $set: { openingDue: input.amount } }, { session });
      await audit.record(
        { actor: actor.id, action: 'CORRECT', entity: ENTITY, entityId: customer._id, reason: input.reason, before: { target: 'CUSTOMER', code: customer.code, openingDue: customer.openingDue }, after: { openingDue: input.amount } },
        session,
      );
      return;
    }
    if (input.target === 'SUPPLIER') {
      const supplier = await Supplier.findById(input.supplierId, { code: 1, openingPayable: 1 }).session(session).lean();
      if (!supplier) throw notFound('Supplier');
      const diff = input.amount - supplier.openingPayable;
      if (diff === 0) throw nothingChanged();
      const paid = await openingPaidOf(supplier._id, session);
      if (input.amount < paid) {
        throw new AppError('BUSINESS_RULE', `${fromPaisa(paid)} has already been paid against this opening payable. Enter at least that, or void those payments first.`);
      }
      await ledger.post([{ partyType: 'SUPPLIER', party: supplier._id, kind: 'OPENING_ADJ', ...(diff > 0 ? { credit: diff } : { debit: -diff }), date, ref, note: input.reason }], session, actor.id);
      await Supplier.updateOne({ _id: supplier._id }, { $set: { openingPayable: input.amount } }, { session });
      await audit.record(
        { actor: actor.id, action: 'CORRECT', entity: ENTITY, entityId: supplier._id, reason: input.reason, before: { target: 'SUPPLIER', code: supplier.code, openingPayable: supplier.openingPayable }, after: { openingPayable: input.amount } },
        session,
      );
      return;
    }

    const product = (await productsWithUnits([input.productId], session)).get(input.productId);
    if (!product) throw notFound('Product');
    if (!product.unit.allowDecimals && !isWhole(input.qty)) throw wholeQtyError('qty', product.unit);
    const line = await OpeningStockLine.findOne({ product: product._id }).session(session).lean();
    const before = { qty: line?.qty ?? 0, unitCost: line?.unitCost ?? 0 };
    if (before.qty === input.qty && (before.unitCost === input.unitCost || input.qty === 0)) throw nothingChanged();

    let avgCost: { before: number; after: number } | null = null;
    if (before.qty > 0 && before.unitCost !== input.unitCost && input.qty > 0) {
      avgCost = await stock.revalue(product._id, { qty: Math.min(before.qty, input.qty), oldCost: before.unitCost, newCost: input.unitCost }, session);
    }
    const diff = input.qty - before.qty;
    if (diff > 0) await stock.stockIn([{ product: product._id, qty: diff, unitCost: input.unitCost }], { ...ctx, type: 'OPENING_ADJ' }, session);
    if (diff < 0) await stock.stockOut([{ product: product._id, qty: -diff }], { ...ctx, type: 'OPENING_ADJ' }, session);

    if (input.qty === 0) await OpeningStockLine.deleteOne({ product: product._id }, { session });
    else await OpeningStockLine.updateOne({ product: product._id }, { $set: { qty: input.qty, unitCost: input.unitCost } }, { upsert: true, session });
    await audit.record(
      { actor: actor.id, action: 'CORRECT', entity: ENTITY, entityId: product._id, reason: input.reason, before: { target: 'STOCK', code: product.code, ...before }, after: { qty: input.qty, unitCost: input.unitCost, avgCost } },
      session,
    );
  });
  return view();
}
