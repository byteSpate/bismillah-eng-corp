/**
 * Stock receipts (schema.md §2 stockReceipts, trd.md §6.4 `/stock-receipts`): goods into
 * Engineering stock. One transaction saves the receipt and posts a RECEIPT_IN movement per line
 * through StockService (moving average cost). A void reverses those movements; when the goods
 * have gone out the reversal fails with 409 INSUFFICIENT_STOCK (same rule as Inventory's purchases).
 * From a PO issued: each product must be a goods line of it with that much left to receive; the
 * receipt adds to (and its void takes off) the PO's `receivedQty`.
 */
import mongoose, { type Types } from 'mongoose';
import { costValue } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type {
  CreateStockReceiptInput,
  StockReceiptListItem,
  StockReceiptListQuery,
  StockReceiptView,
  StockReceiptVoidInput,
} from '@shared/schemas/stock-receipts';
import { fromCost, fromMilli, fromPaisa } from '@shared/units';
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
import { Supplier } from '../suppliers/supplier.model';
import { Unit } from '../units/unit.model';
import { User } from '../users/user.model';
import { VendorOrder } from '../vendor-orders/vendor-order.model';
import * as pos from '../vendor-orders/vendor-orders.service';
import { StockReceipt, type StockReceiptDoc } from './stock-receipt.model';

const ENTITY = 'StockReceipt';
const REF_TYPE = 'STOCK_RECEIPT';
const alreadyVoided = (): AppError => new AppError('BUSINESS_RULE', 'This receipt is already voided.');
const invalid = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);

export async function create(input: CreateStockReceiptInput, actor: Actor): Promise<StockReceiptView> {
  const id = await withTx(async (session) => {
    const ids = input.lines.map((l) => new mongoose.Types.ObjectId(l.productId));
    const products = await Product.find({ _id: { $in: ids } }, { unit: 1, isActive: 1 }).session(session).lean();
    const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).session(session).lean();
    const productById = new Map(products.map((p) => [String(p._id), p]));
    const unitById = new Map(units.map((u) => [String(u._id), u]));
    const po = input.vendorOrderId ? await pos.openForUse(input.vendorOrderId, session) : null;
    let supplier = po?.supplier ?? null;
    if (input.supplierId) {
      const s = await Supplier.findById(input.supplierId, { _id: 1 }).session(session).lean();
      if (!s) throw invalid('supplierId', 'This supplier was not found');
      if (po && String(po.supplier) !== String(s._id)) throw invalid('supplierId', `${po.poNo} is for another supplier`);
      supplier = s._id;
    }
    const received = new Map<string, number>();
    const lines = input.lines.map((l, i) => {
      const p = productById.get(l.productId);
      if (!p) throw notFound('Product');
      if (!p.isActive) {
        throw new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path: `lines.${String(i)}.productId`, message: 'This product is inactive' }]);
      }
      const unit = unitById.get(String(p.unit));
      if (unit && !unit.allowDecimals && !isWhole(l.qty)) throw wholeQtyError(`lines.${String(i)}.qty`, unit);
      let vendorOrderLineId: Types.ObjectId | null = null;
      if (po) {
        const pl = po.lines.find((x) => x.lineType === 'GOODS' && x.product && String(x.product) === l.productId);
        if (!pl) throw invalid(`lines.${String(i)}.productId`, `This product is not on ${po.poNo}`);
        const left = pl.qty - pl.receivedQty;
        if (l.qty > left) throw invalid(`lines.${String(i)}.qty`, `Only ${fromMilli(Math.max(0, left))} ${pl.unitLabel} left to receive on ${po.poNo}`);
        vendorOrderLineId = pl._id;
        received.set(String(pl._id), l.qty);
      }
      return { product: p._id, qty: l.qty, unitCost: l.unitCost, vendorOrderLineId };
    });

    const _id = new mongoose.Types.ObjectId();
    const receiptNo = await nextDocNumber('RCV', input.date.slice(0, 4), session);
    await StockReceipt.create([{ _id, receiptNo, date: input.date, supplier, vendorOrder: po?._id ?? null, lines, note: input.note, createdBy: actor.id }], { session });
    if (po) await pos.moveLineQty(po, 'receivedQty', received, session);
    const ref: DocRef = { type: REF_TYPE, id: _id, no: receiptNo };
    await stock.stockIn(lines, { type: 'RECEIPT_IN', ref, date: input.date, actor: actor.id }, session);
    await audit.record(
      { actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { receiptNo, lines: lines.length } },
      session,
    );
    return _id;
  });
  return get(String(id));
}

/** Takes the goods back out. Blocked (409) once any of them has gone out; voiding twice is 422. */
export async function voidReceipt(id: string, input: StockReceiptVoidInput, actor: Actor): Promise<StockReceiptView> {
  await withTx(async (session) => {
    const r = await StockReceipt.findById(id, { receiptNo: 1, status: 1, lines: 1, vendorOrder: 1 }).session(session).lean();
    if (!r) throw notFound('Stock receipt');
    if (r.status === 'VOIDED') throw alreadyVoided();
    try {
      await stock.reverse({ type: REF_TYPE, id: r._id }, { date: todayBizDate(), note: input.reason, actor: actor.id }, session);
    } catch (err) {
      if (err instanceof AppError && err.code === 'INSUFFICIENT_STOCK') {
        throw new AppError('INSUFFICIENT_STOCK', 'Stock from this receipt has already gone out; adjust instead.', err.details);
      }
      throw err;
    }
    const res = await StockReceipt.updateOne(
      { _id: r._id, status: 'ACTIVE' },
      { $set: { status: 'VOIDED', void: { reason: input.reason, by: new mongoose.Types.ObjectId(actor.id), at: new Date() } } },
      { session },
    );
    if (res.modifiedCount !== 1) throw alreadyVoided();
    if (r.vendorOrder) {
      const po = await VendorOrder.findById(r.vendorOrder, { lines: 1 }).session(session).lean();
      if (!po) throw notFound('PO');
      const delta = new Map<string, number>();
      for (const l of r.lines) if (l.vendorOrderLineId) delta.set(String(l.vendorOrderLineId), -l.qty);
      await pos.moveLineQty(po, 'receivedQty', delta, session);
    }
    await audit.record(
      { actor: actor.id, action: 'VOID', entity: ENTITY, entityId: r._id, reason: input.reason, before: { receiptNo: r.receiptNo, lines: r.lines.length } },
      session,
    );
  });
  return get(id);
}

// ---------- reading ----------
type Row = StockReceiptDoc & { _id: Types.ObjectId };
const valueOf = (r: Pick<StockReceiptDoc, 'lines'>): number => r.lines.reduce((sum, l) => sum + costValue(l.qty, l.unitCost), 0);

function listItem(r: Row, names: Map<string, string>): StockReceiptListItem {
  return {
    id: String(r._id),
    receiptNo: r.receiptNo,
    date: r.date,
    lineCount: r.lines.length,
    value: fromPaisa(valueOf(r)),
    status: r.status,
    createdBy: r.createdBy ? (names.get(String(r.createdBy)) ?? null) : null,
  };
}

async function namesOf(ids: readonly (Types.ObjectId | null | undefined)[]): Promise<Map<string, string>> {
  const users = await User.find({ _id: { $in: ids.filter((u) => u) } }, { name: 1 }).lean();
  return new Map(users.map((u) => [String(u._id), u.name]));
}

/** Newest first. `q` matches the start of the receipt number. */
export async function list(q: StockReceiptListQuery): Promise<{ rows: StockReceiptListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.status) filter.status = q.status;
  if (q.supplierId) filter.supplier = new mongoose.Types.ObjectId(q.supplierId);
  if (q.vendorOrderId) filter.vendorOrder = new mongoose.Types.ObjectId(q.vendorOrderId);
  if (q.q) filter.receiptNo = new RegExp(`^${escapeRegex(q.q.toUpperCase())}`);
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    StockReceipt.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    StockReceipt.countDocuments(filter),
  ]);
  const names = await namesOf(rows.map((r) => r.createdBy));
  return { rows: rows.map((r) => listItem(r, names)), total };
}

export async function get(id: string): Promise<StockReceiptView> {
  const r = await StockReceipt.findById(id).lean();
  if (!r) throw notFound('Stock receipt');
  const products = await Product.find({ _id: { $in: r.lines.map((l) => l.product) } }, { code: 1, name: 1, unit: 1 }).lean();
  const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).lean();
  const unitById = new Map(units.map((u) => [String(u._id), { shortName: u.shortName, allowDecimals: u.allowDecimals }]));
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const [names, supplier, po] = await Promise.all([
    namesOf([r.createdBy, r.void?.by]),
    r.supplier ? Supplier.findById(r.supplier, { code: 1, name: 1 }).lean() : null,
    r.vendorOrder ? VendorOrder.findById(r.vendorOrder, { poNo: 1 }).lean() : null,
  ]);
  return {
    ...listItem(r, names),
    note: r.note,
    supplier: supplier ? { id: String(supplier._id), code: supplier.code, name: supplier.name } : null,
    vendorOrder: po ? { id: String(po._id), poNo: po.poNo } : null,
    lines: r.lines.map((l) => {
      const p = productById.get(String(l.product));
      return {
        product: p
          ? { id: String(p._id), code: p.code, name: p.name, unit: unitById.get(String(p.unit)) ?? { shortName: '', allowDecimals: true } }
          : { id: String(l.product), code: '?', name: 'Unknown product', unit: { shortName: '', allowDecimals: true } },
        qty: fromMilli(l.qty),
        unitCost: fromCost(l.unitCost),
        value: fromPaisa(costValue(l.qty, l.unitCost)),
      };
    }),
    void: r.void ? { reason: r.void.reason, by: names.get(String(r.void.by)) ?? 'Unknown', at: r.void.at.toISOString() } : null,
    createdAt: r.createdAt.toISOString(),
  };
}
