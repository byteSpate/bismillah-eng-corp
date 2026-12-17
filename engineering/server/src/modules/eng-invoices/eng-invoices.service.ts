/**
 * Engineering invoices (FR-B1-05, schema.md §9 engInvoices, trd.md §6.4 `/eng-invoices`).
 * One transaction: takes un-invoiced active challans of the order (each challan line becomes a
 * GOODS line at the order line's rate) and service lines (an order SERVICE line up to what is left to
 * invoice, or an extra service), applies discount and VAT (`documentTotals`, half-up), claims the
 * challans, adds to the order's invoiced quantities and state, and posts an ENG_INVOICE debit to the
 * customer through LedgerService. A void reverses all of it; it is refused once money is allocated.
 */
import mongoose, { type Types } from 'mongoose';
import { documentTotals, lineValue, paymentStatus } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type {
  CreateEngInvoiceInput,
  EngInvoiceListItem,
  EngInvoiceListQuery,
  EngInvoiceView,
  EngInvoiceVoidInput,
} from '@shared/schemas/eng-invoices';
import { fromMilli, fromPaisa, fromRate } from '@shared/units';
import { withTx } from '../../lib/db';
import type { DocRef } from '../../lib/doc-ref';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Challan } from '../challans/challan.model';
import { Customer } from '../customers/customer.model';
import { CustomerOrder } from '../customer-orders/customer-order.model';
import * as orders from '../customer-orders/customer-orders.service';
import * as ledger from '../ledger/ledger.service';
import * as settings from '../settings/settings.service';
import { User } from '../users/user.model';
import { EngInvoice, type EngInvoiceDoc, type EngInvoiceLine } from './eng-invoice.model';

const ENTITY = 'EngInvoice';
const REF_TYPE = 'ENG_INVOICE';
const invalid = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);
const alreadyVoided = (): AppError => new AppError('BUSINESS_RULE', 'This invoice is already voided.');

type NewLine = Omit<EngInvoiceLine, '_id'>;

export async function create(input: CreateEngInvoiceInput, actor: Actor): Promise<EngInvoiceView> {
  const vat = await settings.get('vat');
  if (!vat.allowedRates.includes(input.vatRate)) throw invalid('vatRate', 'Pick one of the VAT rates in settings');

  const id = await withTx(async (session) => {
    const order = await CustomerOrder.findById(input.orderId, { orderNo: 1, customer: 1, lines: 1, status: 1 }).session(session).lean();
    if (!order) throw notFound('Order');
    if (order.status !== 'ACTIVE') throw new AppError('BUSINESS_RULE', 'This order is voided.');
    const orderLines = new Map(order.lines.map((l) => [String(l._id), l]));

    // Challans: active, of this order, not yet on an invoice.
    const challanIds = input.challanIds.map((c) => new mongoose.Types.ObjectId(c));
    const challans = await Challan.find({ _id: { $in: challanIds } }, { challanNo: 1, order: 1, status: 1, invoice: 1, lines: 1 }).session(session).lean();
    const challanById = new Map(challans.map((c) => [String(c._id), c]));
    const lines: NewLine[] = [];
    const invoicedDelta = new Map<string, number>();
    const add = (orderLineId: string, qty: number) => invoicedDelta.set(orderLineId, (invoicedDelta.get(orderLineId) ?? 0) + qty);
    input.challanIds.forEach((cid, i) => {
      const c = challanById.get(cid);
      if (!c || String(c.order) !== String(order._id)) throw invalid(`challanIds.${String(i)}`, 'This challan is not on the order');
      if (c.status !== 'ACTIVE') throw invalid(`challanIds.${String(i)}`, `${c.challanNo} is voided`);
      if (c.invoice) throw invalid(`challanIds.${String(i)}`, `${c.challanNo} is already invoiced`);
      for (const cl of c.lines) {
        const ol = orderLines.get(String(cl.orderLineId));
        if (!ol) throw new Error('a challan line points at no order line');
        lines.push({ lineType: 'GOODS', orderLineId: ol._id, challanId: c._id, description: ol.description, unitLabel: ol.unitLabel, qty: cl.qty, rate: ol.rate, amount: 0 });
        add(String(ol._id), cl.qty);
      }
    });

    // Service lines: an order SERVICE line (no more than is left to invoice) or an extra service.
    input.serviceLines.forEach((s, i) => {
      const path = `serviceLines.${String(i)}`;
      let orderLineId: Types.ObjectId | null = null;
      if (s.orderLineId) {
        const ol = orderLines.get(s.orderLineId);
        if (!ol || ol.lineType !== 'SERVICE') throw invalid(`${path}.orderLineId`, 'This is not a service line of the order');
        const left = ol.qty - ol.invoicedQty;
        if (s.qty > left) throw invalid(`${path}.qty`, `Only ${fromMilli(Math.max(0, left))} ${ol.unitLabel} left to invoice`);
        orderLineId = ol._id;
        add(String(ol._id), s.qty);
      }
      lines.push({ lineType: 'SERVICE', orderLineId, challanId: null, description: s.description, unitLabel: s.unitLabel, qty: s.qty, rate: s.rate, amount: 0 });
    });

    const subtotalBefore = lines.reduce((sum, l) => sum + lineValue(l.qty, l.rate), 0);
    if (input.discount > subtotalBefore) throw invalid('discount', 'The discount is more than the subtotal');
    const totals = documentTotals({
      lines: lines.map((l) => ({ qty: l.qty, unitPrice: l.rate, discount: 0 })),
      discount: input.discount,
      vatRate: input.vatRate,
      extraCharges: 0,
    });
    lines.forEach((l, i) => {
      l.amount = totals.lineAmounts[i] ?? 0;
    });

    const _id = new mongoose.Types.ObjectId();
    const invoiceNo = await nextDocNumber('INV', input.date.slice(0, 4), session);
    await EngInvoice.create(
      [
        {
          _id,
          invoiceNo,
          order: order._id,
          customer: order.customer,
          date: input.date,
          dueDate: input.dueDate ?? null,
          challans: challanIds,
          lines,
          subtotal: totals.subtotal,
          discount: input.discount,
          vatRate: input.vatRate,
          vatAmount: totals.vat,
          total: totals.total,
          paidAmount: 0,
          paymentStatus: paymentStatus(totals.total, 0),
          note: input.note,
          createdBy: actor.id,
        },
      ],
      { session },
    );
    if (challanIds.length) {
      const claimed = await Challan.updateMany({ _id: { $in: challanIds }, status: 'ACTIVE', invoice: null }, { $set: { invoice: _id } }, { session });
      if (claimed.modifiedCount !== challanIds.length) throw new AppError('BUSINESS_RULE', 'A challan was invoiced or voided meanwhile. Reload and try again.');
    }
    await orders.moveLineQty(order, 'invoicedQty', invoicedDelta, session);
    await orders.refreshSettled(order._id, session);
    const ref: DocRef = { type: REF_TYPE, id: _id, no: invoiceNo };
    if (totals.total > 0) {
      await ledger.post([{ partyType: 'CUSTOMER', party: order.customer, kind: 'ENG_INVOICE', debit: totals.total, date: input.date, ref }], session, actor.id);
    }
    await audit.record(
      { actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { invoiceNo, orderNo: order.orderNo, total: fromPaisa(totals.total) } },
      session,
    );
    return _id;
  });
  return get(String(id));
}

/** Takes the invoice off the customer's ledger, frees its challans and the order's invoiced quantities. */
export async function voidInvoice(id: string, input: EngInvoiceVoidInput, actor: Actor): Promise<EngInvoiceView> {
  await withTx(async (session) => {
    const inv = await EngInvoice.findById(id, { invoiceNo: 1, order: 1, lines: 1, challans: 1, status: 1, paidAmount: 1, total: 1 }).session(session).lean();
    if (!inv) throw notFound('Invoice');
    if (inv.status === 'VOIDED') throw alreadyVoided();
    if (inv.paidAmount > 0) throw new AppError('BUSINESS_RULE', 'Payments are allocated to this invoice. Void them first.');
    const res = await EngInvoice.updateOne(
      { _id: inv._id, status: 'ACTIVE', paidAmount: 0 },
      { $set: { status: 'VOIDED', void: { reason: input.reason, by: new mongoose.Types.ObjectId(actor.id), at: new Date() } } },
      { session },
    );
    if (res.modifiedCount !== 1) throw alreadyVoided();
    await ledger.reverse({ type: REF_TYPE, id: inv._id }, { date: todayBizDate(), note: input.reason }, session, actor.id);
    await Challan.updateMany({ _id: { $in: inv.challans }, invoice: inv._id }, { $set: { invoice: null } }, { session });
    const order = await CustomerOrder.findById(inv.order, { lines: 1 }).session(session).lean();
    if (!order) throw notFound('Order');
    const delta = new Map<string, number>();
    for (const l of inv.lines) {
      if (l.orderLineId) delta.set(String(l.orderLineId), (delta.get(String(l.orderLineId)) ?? 0) - l.qty);
    }
    await orders.moveLineQty(order, 'invoicedQty', delta, session);
    await orders.refreshSettled(order._id, session);
    await audit.record(
      { actor: actor.id, action: 'VOID', entity: ENTITY, entityId: inv._id, reason: input.reason, before: { invoiceNo: inv.invoiceNo, total: fromPaisa(inv.total) } },
      session,
    );
  });
  return get(id);
}

// ---------- reading ----------
type Row = EngInvoiceDoc & { _id: Types.ObjectId };
type Refs = Awaited<ReturnType<typeof refsOf>>;

async function refsOf(rows: readonly Row[]) {
  const [orderRows, customers, users] = await Promise.all([
    CustomerOrder.find({ _id: { $in: rows.map((r) => r.order) } }, { orderNo: 1, customerPoNo: 1, title: 1 }).lean(),
    Customer.find({ _id: { $in: rows.map((r) => r.customer) } }, { code: 1, name: 1 }).lean(),
    User.find({ _id: { $in: rows.flatMap((r) => [r.createdBy, r.void?.by]).filter((u) => u) } }, { name: 1 }).lean(),
  ]);
  return {
    orders: new Map(orderRows.map((o) => [String(o._id), { id: String(o._id), orderNo: o.orderNo, customerPoNo: o.customerPoNo, title: o.title }])),
    customers: new Map(customers.map((c) => [String(c._id), { id: String(c._id), code: c.code, name: c.name }])),
    names: new Map(users.map((u) => [String(u._id), u.name])),
  };
}

function listItem(r: Row, refs: Refs): EngInvoiceListItem {
  return {
    id: String(r._id),
    invoiceNo: r.invoiceNo,
    date: r.date,
    dueDate: r.dueDate,
    order: refs.orders.get(String(r.order)) ?? { id: String(r.order), orderNo: '?', customerPoNo: null, title: '' },
    customer: refs.customers.get(String(r.customer)) ?? { id: String(r.customer), code: '?', name: 'Unknown customer' },
    total: fromPaisa(r.total),
    paidAmount: fromPaisa(r.paidAmount),
    due: fromPaisa(r.status === 'VOIDED' ? 0 : r.total - r.paidAmount),
    paymentStatus: r.paymentStatus,
    status: r.status,
    createdBy: r.createdBy ? (refs.names.get(String(r.createdBy)) ?? null) : null,
  };
}

/** Newest first. `q` matches the start of the invoice number. */
export async function list(q: EngInvoiceListQuery): Promise<{ rows: EngInvoiceListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.orderId) filter.order = new mongoose.Types.ObjectId(q.orderId);
  if (q.customerId) filter.customer = new mongoose.Types.ObjectId(q.customerId);
  if (q.paymentStatus) filter.paymentStatus = q.paymentStatus;
  if (q.status) filter.status = q.status;
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.q) filter.invoiceNo = new RegExp(`^${escapeRegex(q.q.toUpperCase())}`);
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    EngInvoice.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    EngInvoice.countDocuments(filter),
  ]);
  const refs = await refsOf(rows);
  return { rows: rows.map((r) => listItem(r, refs)), total };
}

export async function get(id: string): Promise<EngInvoiceView> {
  const r = await EngInvoice.findById(id).lean();
  if (!r) throw notFound('Invoice');
  const [refs, challans] = await Promise.all([refsOf([r]), Challan.find({ _id: { $in: r.challans } }, { challanNo: 1, date: 1 }).sort({ challanNo: 1 }).lean()]);
  const challanNo = new Map(challans.map((c) => [String(c._id), c.challanNo]));
  return {
    ...listItem(r, refs),
    lines: r.lines.map((l) => ({
      id: String(l._id),
      lineType: l.lineType,
      orderLineId: l.orderLineId ? String(l.orderLineId) : null,
      challan: l.challanId ? { id: String(l.challanId), challanNo: challanNo.get(String(l.challanId)) ?? '?' } : null,
      description: l.description,
      unitLabel: l.unitLabel,
      qty: fromMilli(l.qty),
      rate: fromPaisa(l.rate),
      amount: fromPaisa(l.amount),
    })),
    challans: challans.map((c) => ({ id: String(c._id), challanNo: c.challanNo, date: c.date })),
    subtotal: fromPaisa(r.subtotal),
    discount: fromPaisa(r.discount),
    vatRate: fromRate(r.vatRate),
    vatAmount: fromPaisa(r.vatAmount),
    note: r.note,
    void: r.void ? { reason: r.void.reason, by: refs.names.get(String(r.void.by)) ?? 'Unknown', at: r.void.at.toISOString() } : null,
    createdAt: r.createdAt.toISOString(),
  };
}
