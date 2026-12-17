/**
 * Challans (FR-B1-04, trd.md §5.10, schema.md §9 challans): goods leave Engineering stock against a
 * customer order. One transaction checks OVER_DELIVERY against the order, takes the stock out
 * through StockService (CHALLAN_OUT at the current avgCost; short → 409 INSUFFICIENT_STOCK and
 * nothing is saved), and adds to the order lines' delivered quantity and state. The order is read and
 * written in the same transaction, so two challans racing on one order conflict and one retries.
 * A void puts the goods back (VOID_REVERSAL) and takes the delivery off the order; a challan on an
 * invoice can't be voided until the invoice is.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { costValue } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type { ChallanListItem, ChallanListQuery, ChallanView, ChallanVoidInput, CreateChallanInput } from '@shared/schemas/challans';
import { fromCost, fromMilli, fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import type { DocRef } from '../../lib/doc-ref';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Customer } from '../customers/customer.model';
import { CustomerOrder, type CustomerOrderLine } from '../customer-orders/customer-order.model';
import { orderState } from '../customer-orders/order-state';
import { Product } from '../products/product.model';
import { isWhole, wholeQtyError } from '../products/products.service';
import * as stock from '../stock/stock.service';
import { Unit } from '../units/unit.model';
import { User } from '../users/user.model';
import { Challan, type ChallanDoc } from './challan.model';

const ENTITY = 'Challan';
const REF_TYPE = 'CHALLAN';
const alreadyVoided = (): AppError => new AppError('BUSINESS_RULE', 'This challan is already voided.');

/** Sets the order's delivered quantities (by order line id) and its derived state. */
async function setDelivered(
  orderId: Types.ObjectId,
  lines: readonly CustomerOrderLine[],
  delta: ReadonlyMap<string, number>,
  session: ClientSession,
): Promise<void> {
  const next = lines.map((l) => ({ ...l, deliveredQty: l.deliveredQty + (delta.get(String(l._id)) ?? 0) }));
  const $set: Record<string, unknown> = { state: orderState(next) };
  next.forEach((l, i) => {
    if (delta.has(String(l._id))) $set[`lines.${String(i)}.deliveredQty`] = l.deliveredQty;
  });
  await CustomerOrder.updateOne({ _id: orderId }, { $set }, { session });
}

export async function create(input: CreateChallanInput, actor: Actor): Promise<ChallanView> {
  const id = await withTx(async (session) => {
    const order = await CustomerOrder.findById(input.orderId, { orderNo: 1, customer: 1, lines: 1, status: 1 }).session(session).lean();
    if (!order) throw notFound('Order');
    if (order.status !== 'ACTIVE') throw new AppError('BUSINESS_RULE', 'This order is voided.');
    const orderLines = new Map(order.lines.map((l) => [String(l._id), l]));
    const products = await Product.find({ _id: { $in: order.lines.map((l) => l.product).filter((p) => p) } }, { unit: 1 }).session(session).lean();
    const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).session(session).lean();
    const unitOfProduct = new Map(products.map((p) => [String(p._id), units.find((u) => String(u._id) === String(p.unit))]));

    const lines = input.lines.map((l, i) => {
      const path = `lines.${String(i)}`;
      const ol = orderLines.get(l.orderLineId);
      if (!ol) throw new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path: `${path}.orderLineId`, message: 'This line is not on the order' }]);
      if (ol.lineType !== 'GOODS' || !ol.product) {
        throw new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path: `${path}.orderLineId`, message: 'A service line is not delivered on a challan' }]);
      }
      const unit = unitOfProduct.get(String(ol.product));
      if (unit && !unit.allowDecimals && !isWhole(l.qty)) throw wholeQtyError(`${path}.qty`, unit);
      const remaining = ol.qty - ol.deliveredQty;
      if (l.qty > remaining) {
        throw new AppError('OVER_DELIVERY', `More than the order's remaining quantity of ${ol.productCode ?? ol.description}.`, [
          { path: `${path}.qty`, message: `Only ${fromMilli(Math.max(0, remaining))} ${ol.unitLabel} left to deliver.` },
        ]);
      }
      return { orderLineId: ol._id, product: ol.product, productCode: ol.productCode ?? '', productName: ol.productName ?? ol.description, qty: l.qty };
    });

    const _id = new mongoose.Types.ObjectId();
    const challanNo = await nextDocNumber('CH', input.date.slice(0, 4), session);
    const ref: DocRef = { type: REF_TYPE, id: _id, no: challanNo };
    const moves = await stock.stockOut(lines, { type: 'CHALLAN_OUT', ref, date: input.date, actor: actor.id }, session);
    const costOf = new Map(moves.map((m) => [String(m.product), m.unitCost]));
    await Challan.create(
      [
        {
          _id,
          challanNo,
          order: order._id,
          customer: order.customer,
          date: input.date,
          deliveryAddress: input.deliveryAddress,
          receivedByName: input.receivedByName,
          vehicleNo: input.vehicleNo,
          lines: lines.map((l) => ({ ...l, unitCost: costOf.get(String(l.product)) ?? 0 })),
          createdBy: actor.id,
        },
      ],
      { session },
    );
    await setDelivered(order._id, order.lines, new Map(lines.map((l) => [String(l.orderLineId), l.qty])), session);
    await audit.record(
      { actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { challanNo, orderNo: order.orderNo, lines: lines.length } },
      session,
    );
    return _id;
  });
  return get(String(id));
}

/** Puts the goods back and takes the delivery off the order. Blocked while on an invoice. */
export async function voidChallan(id: string, input: ChallanVoidInput, actor: Actor): Promise<ChallanView> {
  await withTx(async (session) => {
    const c = await Challan.findById(id, { challanNo: 1, order: 1, lines: 1, status: 1, invoice: 1 }).session(session).lean();
    if (!c) throw notFound('Challan');
    if (c.status === 'VOIDED') throw alreadyVoided();
    if (c.invoice) throw new AppError('BUSINESS_RULE', 'This challan is on an invoice. Void the invoice first.');
    await stock.reverse({ type: REF_TYPE, id: c._id }, { date: todayBizDate(), note: input.reason, actor: actor.id }, session);
    const res = await Challan.updateOne(
      { _id: c._id, status: 'ACTIVE', invoice: null },
      { $set: { status: 'VOIDED', void: { reason: input.reason, by: new mongoose.Types.ObjectId(actor.id), at: new Date() } } },
      { session },
    );
    if (res.modifiedCount !== 1) throw alreadyVoided();
    const order = await CustomerOrder.findById(c.order, { lines: 1 }).session(session).lean();
    if (!order) throw notFound('Order');
    const delta = new Map<string, number>();
    for (const l of c.lines) delta.set(String(l.orderLineId), (delta.get(String(l.orderLineId)) ?? 0) - l.qty);
    await setDelivered(order._id, order.lines, delta, session);
    await audit.record(
      { actor: actor.id, action: 'VOID', entity: ENTITY, entityId: c._id, reason: input.reason, before: { challanNo: c.challanNo, lines: c.lines.length } },
      session,
    );
  });
  return get(id);
}

// ---------- reading ----------
type Row = ChallanDoc & { _id: Types.ObjectId };
type OrderRef = ChallanListItem['order'];
type CustomerRef = ChallanListItem['customer'];

async function refsOf(rows: readonly Row[]): Promise<{ orders: Map<string, OrderRef>; customers: Map<string, CustomerRef>; names: Map<string, string> }> {
  const [orders, customers, users] = await Promise.all([
    CustomerOrder.find({ _id: { $in: rows.map((r) => r.order) } }, { orderNo: 1, customerPoNo: 1, title: 1 }).lean(),
    Customer.find({ _id: { $in: rows.map((r) => r.customer) } }, { code: 1, name: 1 }).lean(),
    User.find({ _id: { $in: rows.flatMap((r) => [r.createdBy, r.void?.by]).filter((u) => u) } }, { name: 1 }).lean(),
  ]);
  return {
    orders: new Map(orders.map((o) => [String(o._id), { id: String(o._id), orderNo: o.orderNo, customerPoNo: o.customerPoNo, title: o.title }])),
    customers: new Map(customers.map((c) => [String(c._id), { id: String(c._id), code: c.code, name: c.name }])),
    names: new Map(users.map((u) => [String(u._id), u.name])),
  };
}

function listItem(r: Row, refs: Awaited<ReturnType<typeof refsOf>>): ChallanListItem {
  return {
    id: String(r._id),
    challanNo: r.challanNo,
    date: r.date,
    order: refs.orders.get(String(r.order)) ?? { id: String(r.order), orderNo: '?', customerPoNo: null, title: '' },
    customer: refs.customers.get(String(r.customer)) ?? { id: String(r.customer), code: '?', name: 'Unknown customer' },
    lineCount: r.lines.length,
    invoiced: r.invoice !== null,
    status: r.status,
    createdBy: r.createdBy ? (refs.names.get(String(r.createdBy)) ?? null) : null,
  };
}

/** Newest first. `q` matches the start of the challan number. */
export async function list(q: ChallanListQuery): Promise<{ rows: ChallanListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.orderId) filter.order = new mongoose.Types.ObjectId(q.orderId);
  if (q.customerId) filter.customer = new mongoose.Types.ObjectId(q.customerId);
  if (q.status) filter.status = q.status;
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.q) filter.challanNo = new RegExp(`^${escapeRegex(q.q.toUpperCase())}`);
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    Challan.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Challan.countDocuments(filter),
  ]);
  const refs = await refsOf(rows);
  return { rows: rows.map((r) => listItem(r, refs)), total };
}

export async function get(id: string): Promise<ChallanView> {
  const r = await Challan.findById(id).lean();
  if (!r) throw notFound('Challan');
  const [refs, order] = await Promise.all([refsOf([r]), CustomerOrder.findById(r.order, { lines: 1 }).lean()]);
  const orderLines = new Map((order?.lines ?? []).map((l) => [String(l._id), l]));
  const lines = r.lines.map((l) => {
    const ol = orderLines.get(String(l.orderLineId));
    return {
      orderLineId: String(l.orderLineId),
      product: { id: String(l.product), code: l.productCode, name: l.productName },
      description: ol?.description ?? l.productName,
      unitLabel: ol?.unitLabel ?? '',
      qty: fromMilli(l.qty),
      unitCost: fromCost(l.unitCost),
      value: fromPaisa(costValue(l.qty, l.unitCost)),
    };
  });
  return {
    ...listItem(r, refs),
    deliveryAddress: r.deliveryAddress,
    receivedByName: r.receivedByName,
    vehicleNo: r.vehicleNo,
    lines,
    costValue: fromPaisa(r.lines.reduce((sum, l) => sum + costValue(l.qty, l.unitCost), 0)),
    void: r.void ? { reason: r.void.reason, by: refs.names.get(String(r.void.by)) ?? 'Unknown', at: r.void.at.toISOString() } : null,
    createdAt: r.createdAt.toISOString(),
  };
}
