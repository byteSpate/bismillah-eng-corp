/**
 * PO received and direct jobs (prd.md FR-B1-01…03, FR-B1-07; schema.md §9 customerOrders;
 * app-flow.md §5.1). An order has no stock or money effect by itself: challans take the stock and
 * invoices post to the ledger. It can be changed freely until something is delivered or invoiced;
 * after that only its note changes.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { lineValue } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type {
  CreateCustomerOrderInput,
  CustomerOrderListItem,
  CustomerOrderListQuery,
  CustomerOrderView,
  OrderLineInput,
  UpdateCustomerOrderInput,
} from '@shared/schemas/customer-orders';
import { MAX_ORDER_ATTACHMENTS } from '@shared/schemas/customer-orders';
import { fromMilli, fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import { AppError, isDuplicateKeyError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Customer } from '../customers/customer.model';
import { EngInvoice } from '../eng-invoices/eng-invoice.model';
import { StoredFile } from '../files/file.model';
import * as files from '../files/files.service';
import { Product } from '../products/product.model';
import { isWhole, wholeQtyError } from '../products/products.service';
import { Unit } from '../units/unit.model';
import { User } from '../users/user.model';
import { CustomerOrder, type CustomerOrderDoc, type CustomerOrderLine } from './customer-order.model';
import { isEditable, orderState } from './order-state';

const ENTITY = 'CustomerOrder';

/**
 * Adds `delta` (milli-units, by order line id) to the lines' delivered or invoiced quantity and
 * re-derives the state. Called by challans and invoices inside their transaction, with the order
 * they read in it, so concurrent writers of one order conflict and retry.
 */
export async function moveLineQty(
  order: { _id: Types.ObjectId; lines: readonly CustomerOrderLine[] },
  field: 'deliveredQty' | 'invoicedQty',
  delta: ReadonlyMap<string, number>,
  session: ClientSession,
): Promise<void> {
  const next = order.lines.map((l) => ({ ...l, [field]: l[field] + (delta.get(String(l._id)) ?? 0) }));
  const $set: Record<string, unknown> = { state: orderState(next) };
  next.forEach((l, i) => {
    if (delta.has(String(l._id))) $set[`lines.${String(i)}.${field}`] = l[field];
  });
  await CustomerOrder.updateOne({ _id: order._id }, { $set }, { session });
}

/**
 * Re-derives the order's state with its invoices' payments (FR-B1-07 Paid: fully invoiced and every
 * active invoice paid in full). Invoices and payments call it inside their transaction.
 */
export async function refreshSettled(orderId: Types.ObjectId, session: ClientSession): Promise<void> {
  const order = await CustomerOrder.findById(orderId, { lines: 1 }).session(session).lean();
  if (!order) return;
  const invoices = await EngInvoice.find({ order: orderId, status: 'ACTIVE' }, { total: 1, paidAmount: 1 }).session(session).lean();
  const settled = invoices.length > 0 && invoices.every((i) => i.paidAmount >= i.total);
  await CustomerOrder.updateOne({ _id: orderId }, { $set: { state: orderState(order.lines, settled) } }, { session });
}

const invalid = (path: string, message: string): AppError =>
  new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);
const duplicatePo = (): AppError =>
  new AppError('DUPLICATE', 'This customer already has an order with that PO number.', [
    { path: 'customerPoNo', message: 'Already used for this customer' },
  ]);

type NewLine = Omit<CustomerOrderLine, '_id'>;

/** Checks every GOODS product (active, whole units where the unit needs it) and prices each line. */
async function buildLines(input: readonly OrderLineInput[], session: ClientSession): Promise<NewLine[]> {
  const ids = input.flatMap((l) => (l.lineType === 'GOODS' && l.productId ? [new mongoose.Types.ObjectId(l.productId)] : []));
  const products = await Product.find({ _id: { $in: ids } }, { code: 1, name: 1, unit: 1, isActive: 1 }).session(session).lean();
  const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).session(session).lean();
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const unitById = new Map(units.map((u) => [String(u._id), u]));
  return input.map((l, i) => {
    const at = `lines.${String(i)}`;
    const base = { qty: l.qty, rate: l.rate, amount: lineValue(l.qty, l.rate), deliveredQty: 0, invoicedQty: 0 };
    if (l.lineType === 'SERVICE') {
      return { ...base, lineType: 'SERVICE', product: null, productCode: null, productName: null, description: l.description ?? '', unitLabel: l.unitLabel ?? '' };
    }
    const p = l.productId ? productById.get(l.productId) : undefined;
    if (!p) throw invalid(`${at}.productId`, 'This product was not found');
    if (!p.isActive) throw invalid(`${at}.productId`, 'This product is inactive');
    const unit = unitById.get(String(p.unit));
    if (unit && !unit.allowDecimals && !isWhole(l.qty)) throw wholeQtyError(`${at}.qty`, unit);
    return {
      ...base,
      lineType: 'GOODS',
      product: p._id,
      productCode: p.code,
      productName: p.name,
      description: l.description || p.name,
      unitLabel: unit?.shortName ?? '',
    };
  });
}

async function activeCustomer(id: string, session: ClientSession): Promise<Types.ObjectId> {
  const c = await Customer.findById(id, { isActive: 1 }).session(session).lean();
  if (!c) throw invalid('customerId', 'This customer was not found');
  if (!c.isActive) throw invalid('customerId', 'This customer is inactive');
  return c._id;
}

/** PO numbers and dates belong to kind PO only. */
function poFields(kind: CustomerOrderDoc['kind'], customerPoNo: string | null | undefined, poDate: string | null | undefined) {
  if (kind === 'DIRECT') return { customerPoNo: null, poDate: null };
  if (!customerPoNo) throw invalid('customerPoNo', "Enter the customer's PO number");
  if (!poDate) throw invalid('poDate', 'Enter the PO date');
  return { customerPoNo, poDate };
}

export async function create(input: CreateCustomerOrderInput, actor: Actor): Promise<CustomerOrderView> {
  try {
    const id = await withTx(async (session) => {
      const customer = await activeCustomer(input.customerId, session);
      const lines = await buildLines(input.lines, session);
      const _id = new mongoose.Types.ObjectId();
      const orderNo = await nextDocNumber('JOB', todayBizDate().slice(0, 4), session);
      await CustomerOrder.create(
        [
          {
            _id,
            orderNo,
            kind: input.kind,
            ...poFields(input.kind, input.customerPoNo, input.poDate),
            customer,
            title: input.title,
            siteAddress: input.siteAddress ?? null,
            deliveryDate: input.deliveryDate ?? null,
            lines,
            subtotal: lines.reduce((sum, l) => sum + l.amount, 0),
            state: orderState(lines),
            note: input.note ?? null,
            createdBy: actor.id,
          },
        ],
        { session },
      );
      await audit.record(
        { actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { orderNo, kind: input.kind, lines: lines.length } },
        session,
      );
      return _id;
    });
    return await get(String(id));
  } catch (err) {
    throw isDuplicateKeyError(err) ? duplicatePo() : err;
  }
}

/** Before any delivery or invoice: any field. After: the note only (422 otherwise). */
export async function update(id: string, input: UpdateCustomerOrderInput, actor: Actor): Promise<CustomerOrderView> {
  try {
    await withTx(async (session) => {
      const order = await CustomerOrder.findById(id).session(session);
      if (!order) throw notFound('Order');
      if (order.status === 'VOIDED') throw new AppError('BUSINESS_RULE', 'This order is voided.');
      const before = { kind: order.kind, customerPoNo: order.customerPoNo, title: order.title, lines: order.lines.length, subtotal: order.subtotal, note: order.note };
      const onlyNote = Object.keys(input).every((k) => k === 'note');
      if (!onlyNote && !isEditable(order.lines)) {
        throw new AppError('BUSINESS_RULE', 'Goods have been delivered or invoiced on this order; only the note can change now.');
      }
      if (input.customerId !== undefined) order.customer = await activeCustomer(input.customerId, session);
      if (input.kind !== undefined) order.kind = input.kind;
      if (input.kind !== undefined || input.customerPoNo !== undefined || input.poDate !== undefined) {
        const po = poFields(order.kind, input.customerPoNo === undefined ? order.customerPoNo : input.customerPoNo, input.poDate === undefined ? order.poDate : input.poDate);
        order.customerPoNo = po.customerPoNo;
        order.poDate = po.poDate;
      }
      if (input.title !== undefined) order.title = input.title;
      if (input.siteAddress !== undefined) order.siteAddress = input.siteAddress;
      if (input.deliveryDate !== undefined) order.deliveryDate = input.deliveryDate;
      if (input.note !== undefined) order.note = input.note;
      if (input.lines !== undefined) {
        const lines = await buildLines(input.lines, session);
        order.set('lines', lines);
        order.subtotal = lines.reduce((sum, l) => sum + l.amount, 0);
        order.state = orderState(lines);
      }
      await order.save({ session });
      await audit.record({ actor: actor.id, action: 'UPDATE', entity: ENTITY, entityId: order._id, before, after: input }, session);
    });
  } catch (err) {
    throw isDuplicateKeyError(err) ? duplicatePo() : err;
  }
  return get(id);
}

/** FR-B1-01: the customer's PO file (pdf, jpg or png). At most MAX_ORDER_ATTACHMENTS per order. */
export async function addAttachment(id: string, upload: files.Upload, actor: Actor): Promise<CustomerOrderView> {
  const order = await CustomerOrder.findById(id, { attachments: 1 }).lean();
  if (!order) throw notFound('Order');
  if (order.attachments.length >= MAX_ORDER_ATTACHMENTS) {
    throw new AppError('BUSINESS_RULE', `An order holds at most ${String(MAX_ORDER_ATTACHMENTS)} files.`);
  }
  await files.store(upload, { type: 'CUSTOMER_ORDER', id: order._id }, actor, (save) =>
    withTx(async (session) => {
      const file = await save(session);
      const res = await CustomerOrder.updateOne(
        { _id: order._id, [`attachments.${String(MAX_ORDER_ATTACHMENTS - 1)}`]: { $exists: false } },
        { $push: { attachments: file._id } },
        { session },
      );
      if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', `An order holds at most ${String(MAX_ORDER_ATTACHMENTS)} files.`);
      await audit.record(
        { actor: actor.id, action: 'UPDATE', entity: ENTITY, entityId: order._id, after: { attachment: file.originalName } },
        session,
      );
    }),
  );
  return get(id);
}

// ---------- reading ----------
type Row = CustomerOrderDoc & { _id: Types.ObjectId };
type CustomerRef = CustomerOrderListItem['customer'];

async function customersOf(ids: readonly Types.ObjectId[]): Promise<Map<string, CustomerRef>> {
  const rows = await Customer.find({ _id: { $in: ids } }, { code: 1, name: 1 }).lean();
  return new Map(rows.map((c) => [String(c._id), { id: String(c._id), code: c.code, name: c.name }]));
}

function listItem(o: Row, customers: Map<string, CustomerRef>): CustomerOrderListItem {
  return {
    id: String(o._id),
    orderNo: o.orderNo,
    kind: o.kind,
    customerPoNo: o.customerPoNo,
    poDate: o.poDate,
    customer: customers.get(String(o.customer)) ?? { id: String(o.customer), code: '?', name: 'Unknown customer' },
    title: o.title,
    deliveryDate: o.deliveryDate,
    subtotal: fromPaisa(o.subtotal),
    state: o.state,
    status: o.status,
    createdAt: o.createdAt.toISOString(),
  };
}

/** Newest first. `q` matches the start of the order number or the customer's PO number, or any part of the title. */
export async function list(q: CustomerOrderListQuery): Promise<{ rows: CustomerOrderListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.customerId) filter.customer = new mongoose.Types.ObjectId(q.customerId);
  if (q.state) filter.state = q.state;
  if (q.kind) filter.kind = q.kind;
  if (q.q) {
    const start = new RegExp(`^${escapeRegex(q.q)}`, 'i');
    filter.$or = [{ orderNo: start }, { customerPoNo: start }, { title: new RegExp(escapeRegex(q.q), 'i') }];
  }
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    CustomerOrder.find(filter, { lines: 0 }).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    CustomerOrder.countDocuments(filter),
  ]);
  const customers = await customersOf(rows.map((r) => r.customer));
  return { rows: rows.map((r) => listItem({ ...r, lines: [] }, customers)), total };
}

export async function get(id: string): Promise<CustomerOrderView> {
  const o = await CustomerOrder.findById(id).lean();
  if (!o) throw notFound('Order');
  const goodsIds = o.lines.flatMap((l) => (l.product ? [l.product] : []));
  const [customers, products, attachments, creator] = await Promise.all([
    customersOf([o.customer]),
    Product.find({ _id: { $in: goodsIds } }, { unit: 1 }).lean(),
    StoredFile.find({ _id: { $in: o.attachments } }, { originalName: 1, mimeType: 1, size: 1 }).lean(),
    o.createdBy ? User.findById(o.createdBy, { name: 1 }).lean() : null,
  ]);
  const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { allowDecimals: 1 }).lean();
  const decimalsByUnit = new Map(units.map((u) => [String(u._id), u.allowDecimals]));
  const decimalsByProduct = new Map(products.map((p) => [String(p._id), decimalsByUnit.get(String(p.unit)) ?? true]));
  const fileById = new Map(attachments.map((f) => [String(f._id), f]));
  return {
    ...listItem(o, customers),
    siteAddress: o.siteAddress,
    note: o.note,
    lines: o.lines.map((l) => ({
      id: String(l._id),
      lineType: l.lineType,
      product: l.product
        ? { id: String(l.product), code: l.productCode ?? '?', name: l.productName ?? '', allowDecimals: decimalsByProduct.get(String(l.product)) ?? true }
        : null,
      description: l.description,
      unitLabel: l.unitLabel,
      qty: fromMilli(l.qty),
      rate: fromPaisa(l.rate),
      amount: fromPaisa(l.amount),
      deliveredQty: fromMilli(l.deliveredQty),
      remainingQty: fromMilli(l.lineType === 'GOODS' ? Math.max(0, l.qty - l.deliveredQty) : 0),
      invoicedQty: fromMilli(l.invoicedQty),
    })),
    // In upload order; a missing File row (should not happen) is skipped.
    attachments: o.attachments.flatMap((fid) => {
      const f = fileById.get(String(fid));
      return f ? [files.infoOf(f)] : [];
    }),
    editable: o.status === 'ACTIVE' && isEditable(o.lines),
    createdBy: creator?.name ?? null,
  };
}
