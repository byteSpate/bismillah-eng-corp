/**
 * Purchases (prd.md FR-A3-02…05, app-flow.md §4.2, schema.md §4, trd.md §5.3 landed cost).
 * Save: one transaction numbers the purchase, posts the supplier credit, takes the stock in at the
 * landed cost (received now) and records the amount paid now as a payment voucher.
 * Receive: a goods receipt per delivery, never more than ordered.
 * Void: reverses stock and the purchase's ledger credit. Payments stay: the money really left, so
 * it becomes a supplier advance (owner's choice 2026-12-10).
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { paymentStatus, purchaseTotals } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type { ReceiveStatus } from '@shared/enums';
import type {
  CreatePurchaseInput,
  PendingItem,
  PendingListQuery,
  PurchaseListItem,
  PurchaseListQuery,
  PurchaseView,
  ReceiptInput,
  VoidInput,
} from '@shared/schemas/purchases';
import { fromCost, fromMilli, fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import type { DocRef } from '../../lib/doc-ref';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import * as ledger from '../ledger/ledger.service';
import { Payment } from '../payments/payment.model';
import { Product } from '../products/product.model';
import { isWhole, wholeQtyError } from '../products/products.service';
import * as stock from '../stock/stock.service';
import { Supplier } from '../suppliers/supplier.model';
import { Unit } from '../units/unit.model';
import { User } from '../users/user.model';
import { GoodsReceipt, Purchase, type PurchaseDoc, type PurchaseItem } from './purchase.model';

const ENTITY = 'Purchase';
const yearOf = (bizDate: string): string => bizDate.slice(0, 4);
const fieldError = (path: string, message: string): AppError =>
  new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);

export function receiveStatusOf(items: readonly Pick<PurchaseItem, 'orderedQty' | 'receivedQty'>[]): ReceiveStatus {
  if (items.every((i) => i.receivedQty >= i.orderedQty)) return 'RECEIVED';
  if (items.every((i) => i.receivedQty === 0)) return 'PENDING';
  return 'PARTIAL';
}

interface ProductInfo {
  _id: Types.ObjectId;
  code: string;
  name: string;
  isActive: boolean;
  unit: { shortName: string; allowDecimals: boolean };
}
async function productsById(ids: readonly (string | Types.ObjectId)[], session?: ClientSession): Promise<Map<string, ProductInfo>> {
  const products = await Product.find({ _id: { $in: ids } }, { code: 1, name: 1, unit: 1, isActive: 1 }).session(session ?? null).lean();
  const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).session(session ?? null).lean();
  const unitById = new Map(units.map((u) => [String(u._id), { shortName: u.shortName, allowDecimals: u.allowDecimals }]));
  return new Map(
    products.flatMap((p) => {
      const unit = unitById.get(String(p.unit));
      return unit ? [[String(p._id), { _id: p._id, code: p.code, name: p.name, isActive: p.isActive, unit }] as const] : [];
    }),
  );
}

const productRef = (p: ProductInfo | undefined, id: Types.ObjectId) =>
  p
    ? { id: String(p._id), code: p.code, name: p.name, unit: p.unit }
    : { id: String(id), code: '?', name: 'Unknown product', unit: { shortName: '', allowDecimals: true } };

// ---------- create ----------
/** FR-A3-02…04: saves a purchase; received now → stock in; paid now → a payment voucher. */
export async function create(input: CreatePurchaseInput, actor: Actor): Promise<PurchaseView> {
  const id = await withTx(async (session) => {
    const supplier = await Supplier.findById(input.supplierId, { code: 1, isActive: 1 }).session(session).lean();
    if (!supplier) throw notFound('Supplier');
    if (!supplier.isActive) throw fieldError('supplierId', 'This supplier is inactive. Make them active first.');

    const products = await productsById(input.items.map((i) => i.productId), session);
    input.items.forEach((item, i) => {
      const p = products.get(item.productId);
      if (!p) throw notFound('Product');
      if (!p.isActive) throw fieldError(`items.${String(i)}.productId`, `${p.code} is inactive`);
      if (!p.unit.allowDecimals && !isWhole(item.qty)) throw wholeQtyError(`items.${String(i)}.qty`, p.unit);
    });

    let totals: ReturnType<typeof purchaseTotals>;
    try {
      totals = purchaseTotals({ lines: input.items, discount: input.discount, vatAmount: input.vatAmount, otherCharges: input.otherCharges });
    } catch {
      throw fieldError('discount', 'The discounts are more than the goods are worth');
    }
    const paid = input.payment?.amount ?? 0;
    if (paid > totals.total) throw new AppError('OVER_PAYMENT', 'That is more than the total. Record the extra as a supplier advance from Payments.');

    const _id = new mongoose.Types.ObjectId();
    const purchaseNo = await nextDocNumber('PUR', yearOf(input.date), session);
    const items: PurchaseItem[] = input.items.map((item, i) => ({
      _id: new mongoose.Types.ObjectId(),
      product: new mongoose.Types.ObjectId(item.productId),
      orderedQty: item.qty,
      receivedQty: input.receiveNow ? item.qty : 0,
      unitCost: item.unitCost,
      discount: item.discount,
      lineTotal: totals.lineTotals[i] ?? 0,
      landedUnitCost: totals.landedUnitCosts[i] ?? 0,
    }));
    await Purchase.create(
      [
        {
          _id,
          purchaseNo,
          supplier: supplier._id,
          supplierInvoiceNo: input.supplierInvoiceNo ?? null,
          date: input.date,
          items,
          subtotal: totals.subtotal,
          discount: input.discount,
          vatAmount: input.vatAmount,
          otherCharges: input.otherCharges,
          total: totals.total,
          paidAmount: paid,
          paymentStatus: paymentStatus(totals.total, paid),
          receiveStatus: input.receiveNow ? 'RECEIVED' : 'PENDING',
          note: input.note ?? null,
          createdBy: actor.id,
        },
      ],
      { session },
    );

    const ref: DocRef = { type: 'PURCHASE', id: _id, no: purchaseNo };
    if (totals.total > 0) {
      await ledger.post([{ partyType: 'SUPPLIER', party: supplier._id, kind: 'PURCHASE', credit: totals.total, date: input.date, ref }], session, actor.id);
    }
    if (input.receiveNow) {
      await stock.stockIn(
        items.map((i) => ({ product: i.product, qty: i.orderedQty, unitCost: i.landedUnitCost })),
        { type: 'PURCHASE_IN', ref, date: input.date, actor: actor.id },
        session,
      );
    }
    if (input.payment && paid > 0) {
      const paymentId = new mongoose.Types.ObjectId();
      const paymentNo = await nextDocNumber('PV', yearOf(input.date), session);
      await Payment.create(
        [
          {
            _id: paymentId,
            paymentNo,
            direction: 'OUT',
            partyType: 'SUPPLIER',
            party: supplier._id,
            date: input.date,
            method: input.payment.method,
            amount: paid,
            reference: input.payment.reference ?? null,
            note: `Paid with ${purchaseNo}`,
            allocations: [{ docType: 'PURCHASE', docId: _id, amount: paid }],
            createdBy: actor.id,
          },
        ],
        { session },
      );
      await ledger.post(
        [{ partyType: 'SUPPLIER', party: supplier._id, kind: 'PAYMENT_OUT', debit: paid, date: input.date, ref: { type: 'PAYMENT', id: paymentId, no: paymentNo } }],
        session,
        actor.id,
      );
    }
    await audit.record(
      { actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { purchaseNo, supplier: supplier.code, total: totals.total, paid, receiveNow: input.receiveNow } },
      session,
    );
    return _id;
  });
  return get(String(id));
}

// ---------- receive ----------
/** FR-A3-03: a delivery of pending items. Each line adds stock at the item's landed cost. */
export async function receive(purchaseId: string, input: ReceiptInput, actor: Actor): Promise<PurchaseView> {
  await withTx(async (session) => {
    const purchase = await Purchase.findById(purchaseId).session(session).lean();
    if (!purchase) throw notFound('Purchase');
    if (purchase.status === 'VOIDED') throw new AppError('BUSINESS_RULE', 'This purchase is voided.');
    if (input.date < purchase.date) throw fieldError('date', 'The goods can’t arrive before the purchase date');

    const itemById = new Map(purchase.items.map((i) => [String(i._id), i]));
    const products = await productsById(purchase.items.map((i) => i.product), session);
    const lines = input.lines.map((line, i) => {
      const item = itemById.get(line.itemId);
      if (!item) throw fieldError(`lines.${String(i)}.itemId`, 'This item is not on the purchase');
      const p = products.get(String(item.product));
      if (p && !p.unit.allowDecimals && !isWhole(line.qty)) throw wholeQtyError(`lines.${String(i)}.qty`, p.unit);
      const remaining = item.orderedQty - item.receivedQty;
      if (line.qty > remaining) {
        throw new AppError('OVER_DELIVERY', 'That is more than is still to come.', [
          { path: `lines.${String(i)}.qty`, message: `Only ${fromMilli(remaining)} still to come`, remaining: fromMilli(remaining) },
        ]);
      }
      return { item, qty: line.qty };
    });

    // Conditional per line: a second receipt racing this one can't push an item past its order.
    for (const { item, qty } of lines) {
      const res = await Purchase.updateOne(
        { _id: purchase._id, items: { $elemMatch: { _id: item._id, receivedQty: { $lte: item.orderedQty - qty } } } },
        { $inc: { 'items.$.receivedQty': qty } },
        { session },
      );
      if (res.modifiedCount !== 1) throw new AppError('OVER_DELIVERY', 'That is more than is still to come.');
    }
    const updated = await Purchase.findById(purchase._id, { items: 1 }).session(session).lean();
    if (!updated) throw notFound('Purchase');
    await Purchase.updateOne({ _id: purchase._id }, { $set: { receiveStatus: receiveStatusOf(updated.items) } }, { session });

    const receiptId = new mongoose.Types.ObjectId();
    const receiptNo = await nextDocNumber('GRN', yearOf(input.date), session);
    await GoodsReceipt.create(
      [{ _id: receiptId, receiptNo, purchase: purchase._id, date: input.date, lines: lines.map((l) => ({ itemId: l.item._id, product: l.item.product, qty: l.qty })), createdBy: actor.id }],
      { session },
    );
    await stock.stockIn(
      lines.map((l) => ({ product: l.item.product, qty: l.qty, unitCost: l.item.landedUnitCost })),
      { type: 'PURCHASE_IN', ref: { type: 'GOODS_RECEIPT', id: receiptId, no: receiptNo }, date: input.date, note: purchase.purchaseNo, actor: actor.id },
      session,
    );
    await audit.record(
      { actor: actor.id, action: 'CREATE', entity: 'GoodsReceipt', entityId: receiptId, after: { receiptNo, purchaseNo: purchase.purchaseNo, lines: lines.length } },
      session,
    );
  });
  return get(purchaseId);
}

// ---------- void ----------
/**
 * Voids a purchase: stock taken in (now and by receipts) goes back out, the supplier credit is
 * reversed. Payments stay as an advance. Blocked when the stock has already gone out.
 */
export async function voidPurchase(purchaseId: string, input: VoidInput, actor: Actor): Promise<PurchaseView> {
  await withTx(async (session) => {
    const purchase = await Purchase.findById(purchaseId).session(session).lean();
    if (!purchase) throw notFound('Purchase');
    if (purchase.status === 'VOIDED') throw new AppError('BUSINESS_RULE', 'This purchase is already voided.');
    const date = todayBizDate();
    const ctx = { date, note: input.reason, actor: actor.id };
    const receipts = await GoodsReceipt.find({ purchase: purchase._id, status: 'ACTIVE' }, { _id: 1 }).session(session).lean();
    try {
      await stock.reverse({ type: 'PURCHASE', id: purchase._id }, ctx, session);
      for (const r of receipts) await stock.reverse({ type: 'GOODS_RECEIPT', id: r._id }, ctx, session);
    } catch (err) {
      if (err instanceof AppError && err.code === 'INSUFFICIENT_STOCK') {
        throw new AppError('INSUFFICIENT_STOCK', 'Stock from this purchase has been sold; adjust instead.', err.details);
      }
      throw err;
    }
    await ledger.reverse({ type: 'PURCHASE', id: purchase._id }, { date, note: input.reason }, session, actor.id);
    if (receipts.length) await GoodsReceipt.updateMany({ purchase: purchase._id }, { $set: { status: 'VOIDED' } }, { session });
    const res = await Purchase.updateOne(
      { _id: purchase._id, status: 'ACTIVE' },
      { $set: { status: 'VOIDED', void: { reason: input.reason, by: new mongoose.Types.ObjectId(actor.id), at: new Date() } } },
      { session },
    );
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', 'This purchase is already voided.');
    await audit.record(
      { actor: actor.id, action: 'VOID', entity: ENTITY, entityId: purchase._id, reason: input.reason, before: { purchaseNo: purchase.purchaseNo, total: purchase.total, paid: purchase.paidAmount } },
      session,
    );
  });
  return get(purchaseId);
}

// ---------- reading ----------
type SupplierHead = { _id: Types.ObjectId; code: string; name: string };
const supplierRef = (s: SupplierHead | undefined, id: Types.ObjectId) =>
  s ? { id: String(s._id), code: s.code, name: s.name } : { id: String(id), code: '?', name: 'Unknown supplier' };

function listItem(p: Omit<PurchaseDoc, 'items'> & { _id: Types.ObjectId }, supplier: SupplierHead | undefined): PurchaseListItem {
  return {
    id: String(p._id),
    purchaseNo: p.purchaseNo,
    date: p.date,
    supplier: supplierRef(supplier, p.supplier),
    supplierInvoiceNo: p.supplierInvoiceNo,
    total: fromPaisa(p.total),
    paidAmount: fromPaisa(p.paidAmount),
    due: fromPaisa(Math.max(0, p.total - p.paidAmount)),
    paymentStatus: p.paymentStatus,
    receiveStatus: p.receiveStatus,
    status: p.status,
  };
}

/** Newest first. `q` matches the start of the purchase number or the supplier's invoice number. */
export async function list(q: PurchaseListQuery): Promise<{ rows: PurchaseListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.supplierId) filter.supplier = new mongoose.Types.ObjectId(q.supplierId);
  if (q.paymentStatus) filter.paymentStatus = q.paymentStatus;
  if (q.receiveStatus) filter.receiveStatus = q.receiveStatus;
  if (q.status) filter.status = q.status;
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.q) {
    const text = escapeRegex(q.q);
    filter.$or = [{ purchaseNo: new RegExp(`^${text.toUpperCase()}`) }, { supplierInvoiceNo: new RegExp(`^${text}`, 'i') }];
  }
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    Purchase.find(filter, { items: 0 }).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Purchase.countDocuments(filter),
  ]);
  const suppliers = await Supplier.find({ _id: { $in: rows.map((r) => r.supplier) } }, { code: 1, name: 1 }).lean();
  const byId = new Map(suppliers.map((s) => [String(s._id), s]));
  return { rows: rows.map((r) => listItem(r, byId.get(String(r.supplier)))), total };
}

export async function get(id: string): Promise<PurchaseView> {
  const p = await Purchase.findById(id).lean();
  if (!p) throw notFound('Purchase');
  const [supplier, products, receipts, payments, users] = await Promise.all([
    Supplier.findById(p.supplier, { code: 1, name: 1 }).lean(),
    productsById(p.items.map((i) => i.product)),
    GoodsReceipt.find({ purchase: p._id }).sort({ date: 1, createdAt: 1 }).lean(),
    Payment.find({ 'allocations.docType': 'PURCHASE', 'allocations.docId': p._id }).sort({ date: 1, createdAt: 1 }).lean(),
    User.find({ _id: { $in: [p.createdBy, p.void?.by].filter((u) => u) } }, { name: 1 }).lean(),
  ]);
  const nameOf = (u: Types.ObjectId | null | undefined): string | null => (u ? (users.find((x) => String(x._id) === String(u))?.name ?? null) : null);
  return {
    ...listItem(p, supplier ?? undefined),
    items: p.items.map((i) => ({
      id: String(i._id),
      product: productRef(products.get(String(i.product)), i.product),
      orderedQty: fromMilli(i.orderedQty),
      receivedQty: fromMilli(i.receivedQty),
      unitCost: fromPaisa(i.unitCost),
      discount: fromPaisa(i.discount),
      lineTotal: fromPaisa(i.lineTotal),
      landedUnitCost: fromCost(i.landedUnitCost),
    })),
    subtotal: fromPaisa(p.subtotal),
    discount: fromPaisa(p.discount),
    vatAmount: fromPaisa(p.vatAmount),
    otherCharges: fromPaisa(p.otherCharges),
    note: p.note,
    receipts: receipts.map((r) => ({
      id: String(r._id),
      receiptNo: r.receiptNo,
      date: r.date,
      lines: r.lines.map((l) => ({ itemId: String(l.itemId), qty: fromMilli(l.qty) })),
      status: r.status,
    })),
    payments: payments.map((pay) => ({
      id: String(pay._id),
      paymentNo: pay.paymentNo,
      date: pay.date,
      method: pay.method,
      amount: fromPaisa(pay.allocations.filter((a) => a.docType === 'PURCHASE' && String(a.docId) === String(p._id)).reduce((s, a) => s + a.amount, 0)),
      status: pay.status,
    })),
    void: p.void ? { reason: p.void.reason, by: nameOf(p.void.by) ?? 'Unknown', at: p.void.at.toISOString() } : null,
    createdBy: nameOf(p.createdBy),
    createdAt: p.createdAt.toISOString(),
  };
}

interface PendingRow {
  _id: Types.ObjectId;
  purchaseNo: string;
  date: string;
  supplier: Types.ObjectId;
  item: PurchaseItem;
}

/** FR-A3-03: every item still waiting to come in, oldest purchase first. */
export async function pending(q: PendingListQuery): Promise<{ rows: PendingItem[]; total: number }> {
  const match: Record<string, unknown> = { status: 'ACTIVE', receiveStatus: { $in: ['PENDING', 'PARTIAL'] } };
  if (q.supplierId) match.supplier = new mongoose.Types.ObjectId(q.supplierId);
  if (q.q) match.purchaseNo = new RegExp(`^${escapeRegex(q.q.toUpperCase())}`);
  const { skip, limit } = pageWindow(q);
  const [result] = await Purchase.aggregate<{ rows: PendingRow[]; total: { n: number }[] }>([
    { $match: match },
    { $unwind: '$items' },
    { $match: { $expr: { $lt: ['$items.receivedQty', '$items.orderedQty'] } } },
    { $sort: { date: 1, createdAt: 1, _id: 1 } },
    {
      $facet: {
        rows: [{ $skip: skip }, { $limit: limit }, { $project: { purchaseNo: 1, date: 1, supplier: 1, item: '$items' } }],
        total: [{ $count: 'n' }],
      },
    },
  ]);
  const rows = result?.rows ?? [];
  const [products, suppliers] = await Promise.all([
    productsById(rows.map((r) => r.item.product)),
    Supplier.find({ _id: { $in: rows.map((r) => r.supplier) } }, { code: 1, name: 1 }).lean(),
  ]);
  const supplierById = new Map(suppliers.map((s) => [String(s._id), s]));
  return {
    rows: rows.map((r) => ({
      purchaseId: String(r._id),
      purchaseNo: r.purchaseNo,
      date: r.date,
      supplier: supplierRef(supplierById.get(String(r.supplier)), r.supplier),
      itemId: String(r.item._id),
      product: productRef(products.get(String(r.item.product)), r.item.product),
      orderedQty: fromMilli(r.item.orderedQty),
      receivedQty: fromMilli(r.item.receivedQty),
      remainingQty: fromMilli(r.item.orderedQty - r.item.receivedQty),
    })),
    total: result?.total[0]?.n ?? 0,
  };
}
