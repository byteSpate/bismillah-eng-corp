/**
 * PO issued to a supplier or subcontractor (prd.md FR-B2-01, FR-B2-04; schema.md §9 vendorOrders;
 * app-flow.md §5.2). Saved as a Draft (editable), then Issued (locked) or Cancelled. No stock or
 * money effect by itself: bills made from it fill `billedQty` (and so its state), stock receipts fill
 * `receivedQty`, both through `moveLineQty` inside their own transaction.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { lineValue } from '@shared/calc';
import type {
  CreateVendorOrderInput,
  UpdateVendorOrderInput,
  VendorOrderCancelInput,
  VendorOrderLineInput,
  VendorOrderListItem,
  VendorOrderListQuery,
  VendorOrderView,
} from '@shared/schemas/vendor-orders';
import { fromMilli, fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { CustomerOrder } from '../customer-orders/customer-order.model';
import { Product } from '../products/product.model';
import { isWhole, wholeQtyError } from '../products/products.service';
import { Supplier } from '../suppliers/supplier.model';
import { Unit } from '../units/unit.model';
import { User } from '../users/user.model';
import { VendorOrder, billedState, type VendorOrderDoc, type VendorOrderLine } from './vendor-order.model';

const ENTITY = 'VendorOrder';
const invalid = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);

/**
 * Adds `delta` (milli-units, by PO line id) to the lines' billed or received quantity; billing
 * re-derives the state. Called by bills and stock receipts in their transaction, with the PO they
 * read in it, so two writers of one PO conflict and retry.
 */
export async function moveLineQty(
  po: { _id: Types.ObjectId; lines: readonly VendorOrderLine[] },
  field: 'billedQty' | 'receivedQty',
  delta: ReadonlyMap<string, number>,
  session: ClientSession,
): Promise<void> {
  if (delta.size === 0) return;
  const next = po.lines.map((l) => ({ ...l, [field]: l[field] + (delta.get(String(l._id)) ?? 0) }));
  const $set: Record<string, unknown> = field === 'billedQty' ? { state: billedState(next) } : {};
  next.forEach((l, i) => {
    if (delta.has(String(l._id))) $set[`lines.${String(i)}.${field}`] = l[field];
  });
  const res = await VendorOrder.updateOne({ _id: po._id, state: { $in: ['ISSUED', 'PARTLY_BILLED', 'BILLED'] } }, { $set }, { session });
  if (res.matchedCount !== 1) throw new AppError('BUSINESS_RULE', 'This PO was cancelled meanwhile. Reload and try again.');
}

/** A PO that bills and receipts can be made from: issued and not cancelled. */
export async function openForUse(id: string, session: ClientSession) {
  const po = await VendorOrder.findById(id, { poNo: 1, supplier: 1, order: 1, lines: 1, state: 1 }).session(session).lean();
  if (!po) throw invalid('vendorOrderId', 'This PO was not found');
  if (po.state === 'DRAFT') throw invalid('vendorOrderId', `${po.poNo} is still a draft; issue it first`);
  if (po.state === 'CANCELLED') throw invalid('vendorOrderId', `${po.poNo} is cancelled`);
  return po;
}

type NewLine = Omit<VendorOrderLine, '_id'>;

async function buildLines(input: readonly VendorOrderLineInput[], session: ClientSession): Promise<NewLine[]> {
  const ids = input.flatMap((l) => (l.productId ? [new mongoose.Types.ObjectId(l.productId)] : []));
  const products = await Product.find({ _id: { $in: ids } }, { name: 1, unit: 1, isActive: 1 }).session(session).lean();
  const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).session(session).lean();
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const unitById = new Map(units.map((u) => [String(u._id), u]));
  return input.map((l, i) => {
    const at = `lines.${String(i)}`;
    const base = { lineType: l.lineType, qty: l.qty, rate: l.rate, amount: lineValue(l.qty, l.rate), billedQty: 0, receivedQty: 0 };
    if (!l.productId) return { ...base, product: null, description: l.description ?? '', unitLabel: l.unitLabel ?? '' };
    const p = productById.get(l.productId);
    if (!p) throw invalid(`${at}.productId`, 'This product was not found');
    if (!p.isActive) throw invalid(`${at}.productId`, 'This product is inactive');
    const unit = unitById.get(String(p.unit));
    if (unit && !unit.allowDecimals && !isWhole(l.qty)) throw wholeQtyError(`${at}.qty`, unit);
    return { ...base, product: p._id, description: l.description || p.name, unitLabel: unit?.shortName ?? (l.unitLabel ?? '') };
  });
}

async function activeSupplier(id: string, session: ClientSession): Promise<Types.ObjectId> {
  const s = await Supplier.findById(id, { isActive: 1 }).session(session).lean();
  if (!s) throw invalid('supplierId', 'This supplier was not found');
  if (!s.isActive) throw invalid('supplierId', 'This supplier is inactive');
  return s._id;
}

async function jobOf(id: string | null | undefined, session: ClientSession): Promise<Types.ObjectId | null> {
  if (!id) return null;
  const o = await CustomerOrder.findById(id, { status: 1 }).session(session).lean();
  if (!o) throw invalid('orderId', 'This job was not found');
  if (o.status !== 'ACTIVE') throw invalid('orderId', 'This job is voided');
  return o._id;
}

const totalsOf = (lines: readonly NewLine[], vatAmount: number) => {
  const subtotal = lines.reduce((sum, l) => sum + l.amount, 0);
  return { subtotal, vatAmount, total: subtotal + vatAmount };
};

export async function create(input: CreateVendorOrderInput, actor: Actor): Promise<VendorOrderView> {
  const id = await withTx(async (session) => {
    const supplier = await activeSupplier(input.supplierId, session);
    const order = await jobOf(input.orderId, session);
    const lines = await buildLines(input.lines, session);
    const _id = new mongoose.Types.ObjectId();
    const poNo = await nextDocNumber('PO', input.date.slice(0, 4), session);
    await VendorOrder.create(
      [
        {
          _id,
          poNo,
          supplier,
          order,
          date: input.date,
          expectedDate: input.expectedDate ?? null,
          lines,
          ...totalsOf(lines, input.vatAmount),
          terms: input.terms,
          state: 'DRAFT',
          createdBy: actor.id,
        },
      ],
      { session },
    );
    await audit.record({ actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { poNo, lines: lines.length } }, session);
    return _id;
  });
  return get(String(id));
}

/** A Draft only (422 once issued or cancelled). */
export async function update(id: string, input: UpdateVendorOrderInput, actor: Actor): Promise<VendorOrderView> {
  await withTx(async (session) => {
    const po = await VendorOrder.findById(id).session(session);
    if (!po) throw notFound('PO');
    if (po.state !== 'DRAFT') throw new AppError('BUSINESS_RULE', 'Only a draft PO can change. This one is issued or cancelled.');
    const before = { supplier: String(po.supplier), lines: po.lines.length, total: po.total };
    if (input.supplierId !== undefined) po.supplier = await activeSupplier(input.supplierId, session);
    if (input.orderId !== undefined) po.order = await jobOf(input.orderId, session);
    if (input.date !== undefined) po.date = input.date;
    if (input.expectedDate !== undefined) po.expectedDate = input.expectedDate;
    if (po.expectedDate && po.expectedDate < po.date) throw invalid('expectedDate', 'The expected date is before the PO date');
    if (input.terms !== undefined) po.terms = input.terms;
    const lines = input.lines !== undefined ? await buildLines(input.lines, session) : null;
    if (lines) po.set('lines', lines);
    const t = totalsOf(lines ?? po.lines, input.vatAmount ?? po.vatAmount);
    po.subtotal = t.subtotal;
    po.vatAmount = t.vatAmount;
    po.total = t.total;
    await po.save({ session });
    await audit.record({ actor: actor.id, action: 'UPDATE', entity: ENTITY, entityId: po._id, before, after: input }, session);
  });
  return get(id);
}

/** Draft → Issued: locks it; bills and stock receipts can be made from it now. */
export async function issue(id: string, actor: Actor): Promise<VendorOrderView> {
  await withTx(async (session) => {
    const res = await VendorOrder.updateOne({ _id: id, state: 'DRAFT' }, { $set: { state: 'ISSUED', issuedAt: new Date() } }, { session });
    if (res.modifiedCount !== 1) {
      if (!(await VendorOrder.exists({ _id: id }).session(session))) throw notFound('PO');
      throw new AppError('BUSINESS_RULE', 'This PO is already issued or cancelled.');
    }
    await audit.record({ actor: actor.id, action: 'UPDATE', entity: ENTITY, entityId: new mongoose.Types.ObjectId(id), after: { state: 'ISSUED' } }, session);
  });
  return get(id);
}

/** Draft or issued, with nothing billed or received yet (422 otherwise). */
export async function cancel(id: string, input: VendorOrderCancelInput, actor: Actor): Promise<VendorOrderView> {
  await withTx(async (session) => {
    const po = await VendorOrder.findById(id, { poNo: 1, state: 1, total: 1 }).session(session).lean();
    if (!po) throw notFound('PO');
    if (po.state === 'CANCELLED') throw new AppError('BUSINESS_RULE', 'This PO is already cancelled.');
    const res = await VendorOrder.updateOne(
      { _id: po._id, state: { $in: ['DRAFT', 'ISSUED'] }, 'lines.billedQty': { $not: { $gt: 0 } }, 'lines.receivedQty': { $not: { $gt: 0 } } },
      { $set: { state: 'CANCELLED', cancel: { reason: input.reason, by: new mongoose.Types.ObjectId(actor.id), at: new Date() } } },
      { session },
    );
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', 'Bills or stock receipts are made from this PO. Void them first.');
    await audit.record(
      { actor: actor.id, action: 'VOID', entity: ENTITY, entityId: po._id, reason: input.reason, before: { poNo: po.poNo, state: po.state, total: fromPaisa(po.total) } },
      session,
    );
  });
  return get(id);
}

// ---------- reading ----------
type Row = VendorOrderDoc & { _id: Types.ObjectId };
type Refs = Awaited<ReturnType<typeof refsOf>>;

async function refsOf(rows: readonly Row[]) {
  const [suppliers, jobs, users] = await Promise.all([
    Supplier.find({ _id: { $in: rows.map((r) => r.supplier) } }, { code: 1, name: 1 }).lean(),
    CustomerOrder.find({ _id: { $in: rows.flatMap((r) => (r.order ? [r.order] : [])) } }, { orderNo: 1, title: 1 }).lean(),
    User.find({ _id: { $in: rows.flatMap((r) => [r.createdBy, r.cancel?.by]).filter((u) => u) } }, { name: 1 }).lean(),
  ]);
  return {
    suppliers: new Map(suppliers.map((s) => [String(s._id), { id: String(s._id), code: s.code, name: s.name }])),
    jobs: new Map(jobs.map((o) => [String(o._id), { id: String(o._id), orderNo: o.orderNo, title: o.title }])),
    names: new Map(users.map((u) => [String(u._id), u.name])),
  };
}

function listItem(r: Row, refs: Refs): VendorOrderListItem {
  return {
    id: String(r._id),
    poNo: r.poNo,
    date: r.date,
    expectedDate: r.expectedDate,
    supplier: refs.suppliers.get(String(r.supplier)) ?? { id: String(r.supplier), code: '?', name: 'Unknown supplier' },
    order: r.order ? (refs.jobs.get(String(r.order)) ?? { id: String(r.order), orderNo: '?', title: '' }) : null,
    total: fromPaisa(r.total),
    state: r.state,
    createdBy: r.createdBy ? (refs.names.get(String(r.createdBy)) ?? null) : null,
  };
}

/** Newest first. `q` matches the start of the PO number. */
export async function list(q: VendorOrderListQuery): Promise<{ rows: VendorOrderListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.supplierId) filter.supplier = new mongoose.Types.ObjectId(q.supplierId);
  if (q.orderId) filter.order = new mongoose.Types.ObjectId(q.orderId);
  if (q.state) filter.state = q.state;
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.q) filter.poNo = new RegExp(`^${escapeRegex(q.q.toUpperCase())}`);
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    VendorOrder.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    VendorOrder.countDocuments(filter),
  ]);
  const refs = await refsOf(rows);
  return { rows: rows.map((r) => listItem(r, refs)), total };
}

export async function get(id: string): Promise<VendorOrderView> {
  const r = await VendorOrder.findById(id).lean();
  if (!r) throw notFound('PO');
  const products = await Product.find({ _id: { $in: r.lines.flatMap((l) => (l.product ? [l.product] : [])) } }, { code: 1, name: 1, unit: 1 }).lean();
  const [refs, units] = await Promise.all([refsOf([r]), Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { allowDecimals: 1 }).lean()]);
  const decimals = new Map(units.map((u) => [String(u._id), u.allowDecimals]));
  const productById = new Map(products.map((p) => [String(p._id), { id: String(p._id), code: p.code, name: p.name, allowDecimals: decimals.get(String(p.unit)) ?? true }]));
  return {
    ...listItem(r, refs),
    lines: r.lines.map((l) => ({
      id: String(l._id),
      lineType: l.lineType,
      product: l.product ? (productById.get(String(l.product)) ?? { id: String(l.product), code: '?', name: 'Unknown product', allowDecimals: true }) : null,
      description: l.description,
      unitLabel: l.unitLabel,
      qty: fromMilli(l.qty),
      rate: fromPaisa(l.rate),
      amount: fromPaisa(l.amount),
      billedQty: fromMilli(l.billedQty),
      receivedQty: fromMilli(l.receivedQty),
    })),
    subtotal: fromPaisa(r.subtotal),
    vatAmount: fromPaisa(r.vatAmount),
    terms: r.terms,
    issuedAt: r.issuedAt ? r.issuedAt.toISOString() : null,
    cancel: r.cancel ? { reason: r.cancel.reason, by: refs.names.get(String(r.cancel.by)) ?? 'Unknown', at: r.cancel.at.toISOString() } : null,
    createdAt: r.createdAt.toISOString(),
  };
}
