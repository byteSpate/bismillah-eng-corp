/**
 * Engineering payments (prd.md FR-B1-06, FR-B2-03, FR-B7-02; schema.md §6 payments; trd.md §6.4
 * `/payments`), mirroring Inventory's. A money receipt `EMR-…` from a customer posts a PAYMENT_IN
 * ledger credit; what it isn't allocated to (engineering invoices, the opening due) is customer
 * credit. A payment voucher `EPV-…` to a supplier posts a PAYMENT_OUT debit; what it isn't allocated
 * to (bills, the opening payable) is a supplier advance. CREDIT_BALANCE uses that credit or advance:
 * fully allocated, no ledger entry, because the balance already counts it. Voiding reverses it all.
 * An invoice paid in full can move its order to Paid.
 *
 * advance = Σ money paid (active, not CREDIT_BALANCE) − Σ allocated to the opening payable − Σ paidAmount of active bills.
 * credit  = Σ money received (active, not CREDIT_BALANCE) − Σ allocated to the opening due − Σ paidAmount of active invoices.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { paymentStatus } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type {
  CreatePaymentInput,
  CreateReceiptInput,
  CustomerDues,
  PaymentInput,
  PaymentListItem,
  PaymentListQuery,
  PaymentView,
  PaymentVoidInput,
  SupplierDues,
} from '@shared/schemas/payments';
import { fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Bill } from '../bills/bill.model';
import { CustomerOrder } from '../customer-orders/customer-order.model';
import * as orders from '../customer-orders/customer-orders.service';
import { Customer } from '../customers/customer.model';
import { EngInvoice } from '../eng-invoices/eng-invoice.model';
import * as ledger from '../ledger/ledger.service';
import { isLocked } from '../opening/opening.service';
import { Supplier } from '../suppliers/supplier.model';
import { User } from '../users/user.model';
import { Payment, type PaymentDoc } from './payment.model';

const ENTITY = 'Payment';
const OPENING_LABEL = { SUPPLIER: 'Opening payable', CUSTOMER: 'Opening due' } as const;
const oid = (id: string | Types.ObjectId): Types.ObjectId => new mongoose.Types.ObjectId(String(id));
const fieldError = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);
const overPaid = (path: string, message: string): AppError => new AppError('OVER_PAYMENT', 'That is more than is still owed.', [{ path, message }]);

// ---------- what is owed and what is paid ahead ----------
type Summed = 'payments' | 'bills' | 'invoices';
async function sum(model: Summed, pipeline: mongoose.PipelineStage[], session?: ClientSession): Promise<number> {
  const run =
    model === 'payments' ? Payment.aggregate<{ n: number }>(pipeline) : model === 'bills' ? Bill.aggregate<{ n: number }>(pipeline) : EngInvoice.aggregate<{ n: number }>(pipeline);
  const [row] = await run.session(session ?? null);
  return row?.n ?? 0;
}
const paymentsOf = (direction: 'IN' | 'OUT', party: Types.ObjectId) => ({ status: 'ACTIVE', direction, partyType: direction === 'OUT' ? 'SUPPLIER' : 'CUSTOMER', party });

async function openingPaid(direction: 'IN' | 'OUT', party: Types.ObjectId, session?: ClientSession): Promise<number> {
  return sum(
    'payments',
    [
      { $match: { ...paymentsOf(direction, party), 'allocations.docType': 'OPENING' } },
      { $unwind: '$allocations' },
      { $match: { 'allocations.docType': 'OPENING' } },
      { $group: { _id: null, n: { $sum: '$allocations.amount' } } },
    ],
    session,
  );
}
/** Σ active allocations to the supplier's opening payable, in paisa. */
export const openingPaidOf = (supplierId: string | Types.ObjectId, session?: ClientSession): Promise<number> => openingPaid('OUT', oid(supplierId), session);
/** Σ active allocations to the customer's opening due, in paisa. */
export const customerOpeningPaidOf = (customerId: string | Types.ObjectId, session?: ClientSession): Promise<number> => openingPaid('IN', oid(customerId), session);

async function moneyOf(direction: 'IN' | 'OUT', party: Types.ObjectId, session?: ClientSession): Promise<number> {
  return sum('payments', [{ $match: { ...paymentsOf(direction, party), method: { $ne: 'CREDIT_BALANCE' } } }, { $group: { _id: null, n: { $sum: '$amount' } } }], session);
}
/** Money paid to the supplier and not allocated to anything still owed, in paisa. */
export async function advanceOf(supplierId: string | Types.ObjectId, session?: ClientSession): Promise<number> {
  const supplier = oid(supplierId);
  const bills = await sum('bills', [{ $match: { supplier, status: 'ACTIVE' } }, { $group: { _id: null, n: { $sum: '$paidAmount' } } }], session);
  return (await moneyOf('OUT', supplier, session)) - (await openingPaidOf(supplier, session)) - bills;
}
/** Money received from the customer and not allocated to anything still owed (their credit), in paisa. */
export async function creditOf(customerId: string | Types.ObjectId, session?: ClientSession): Promise<number> {
  const customer = oid(customerId);
  const invoices = await sum('invoices', [{ $match: { customer, status: 'ACTIVE' } }, { $group: { _id: null, n: { $sum: '$paidAmount' } } }], session);
  return (await moneyOf('IN', customer, session)) - (await customerOpeningPaidOf(customer, session)) - invoices;
}

/** FR-B2-03: what a supplier can be paid against (GET /payments/dues). */
export async function dues(supplierId: string): Promise<SupplierDues> {
  const supplier = await Supplier.findById(supplierId, { code: 1, name: 1, isActive: 1, balance: 1, openingPayable: 1 }).lean();
  if (!supplier) throw notFound('Supplier');
  const [advance, paidOpening, locked, open] = await Promise.all([
    advanceOf(supplier._id),
    openingPaidOf(supplier._id),
    isLocked(),
    Bill.find({ supplier: supplier._id, status: 'ACTIVE', $expr: { $lt: ['$paidAmount', '$total'] } }, { billNo: 1, supplierBillNo: 1, date: 1, total: 1, paidAmount: 1 })
      .sort({ date: 1, createdAt: 1, _id: 1 })
      .lean(),
  ]);
  const openingDue = supplier.openingPayable - paidOpening;
  return {
    supplier: { id: String(supplier._id), code: supplier.code, name: supplier.name, isActive: supplier.isActive },
    balance: fromPaisa(supplier.balance),
    advance: fromPaisa(Math.max(0, advance)),
    opening: locked && openingDue > 0 ? { payable: fromPaisa(supplier.openingPayable), paid: fromPaisa(paidOpening), due: fromPaisa(openingDue) } : null,
    bills: open.map((b) => ({
      id: String(b._id),
      billNo: b.billNo,
      supplierBillNo: b.supplierBillNo,
      date: b.date,
      total: fromPaisa(b.total),
      paidAmount: fromPaisa(b.paidAmount),
      due: fromPaisa(b.total - b.paidAmount),
    })),
  };
}

/** FR-B1-06: what a customer can pay against (GET /payments/customer-dues). */
export async function customerDues(customerId: string): Promise<CustomerDues> {
  const customer = await Customer.findById(customerId, { code: 1, name: 1, phone: 1, isActive: 1, balance: 1, openingDue: 1 }).lean();
  if (!customer) throw notFound('Customer');
  const [credit, paidOpening, locked, open] = await Promise.all([
    creditOf(customer._id),
    customerOpeningPaidOf(customer._id),
    isLocked(),
    EngInvoice.find({ customer: customer._id, status: 'ACTIVE', $expr: { $lt: ['$paidAmount', '$total'] } }, { invoiceNo: 1, order: 1, date: 1, total: 1, paidAmount: 1 })
      .sort({ date: 1, createdAt: 1, _id: 1 })
      .lean(),
  ]);
  const jobs = await CustomerOrder.find({ _id: { $in: open.map((i) => i.order) } }, { orderNo: 1, title: 1 }).lean();
  const jobById = new Map(jobs.map((o) => [String(o._id), { id: String(o._id), orderNo: o.orderNo, title: o.title }]));
  const openingLeft = customer.openingDue - paidOpening;
  return {
    customer: { id: String(customer._id), code: customer.code, name: customer.name, phone: customer.phone ?? null, isActive: customer.isActive },
    balance: fromPaisa(customer.balance),
    credit: fromPaisa(Math.max(0, credit)),
    opening: locked && openingLeft > 0 ? { due: fromPaisa(customer.openingDue), paid: fromPaisa(paidOpening), left: fromPaisa(openingLeft) } : null,
    invoices: open.map((i) => ({
      id: String(i._id),
      invoiceNo: i.invoiceNo,
      date: i.date,
      order: jobById.get(String(i.order)) ?? { id: String(i.order), orderNo: '?', title: '' },
      total: fromPaisa(i.total),
      paidAmount: fromPaisa(i.paidAmount),
      due: fromPaisa(i.total - i.paidAmount),
    })),
  };
}

// ---------- create ----------
/** POST /payments: a supplier voucher (OUT) or a customer money receipt (IN). */
export async function record(input: PaymentInput, actor: Actor): Promise<PaymentView> {
  return input.direction === 'OUT' ? pay(input, actor) : receive(input, actor);
}

/** FR-B2-03: money to a supplier, against bills and/or the opening payable; the rest is an advance. */
async function pay(input: CreatePaymentInput, actor: Actor): Promise<PaymentView> {
  const id = await withTx(async (session) => {
    const supplier = await Supplier.findById(input.supplierId, { code: 1, openingPayable: 1 }).session(session).lean();
    if (!supplier) throw fieldError('supplierId', 'This supplier was not found');
    // Every payment writes the supplier, so two payments using the same advance can't both commit.
    await Supplier.updateOne({ _id: supplier._id }, { $currentDate: { updatedAt: true } }, { session });
    const _id = new mongoose.Types.ObjectId();
    const paymentNo = await nextDocNumber('EPV', input.date.slice(0, 4), session);

    for (const [i, a] of input.allocations.entries()) {
      const at = `allocations.${String(i)}`;
      if (a.docType === 'OPENING') {
        if (a.docId !== String(supplier._id)) throw fieldError(`${at}.docId`, 'This opening payable is another supplier’s');
        if (!(await isLocked(session))) throw fieldError(`${at}.amount`, 'Lock the opening balance before paying the opening payable');
        const due = supplier.openingPayable - (await openingPaidOf(supplier._id, session));
        if (a.amount > due) throw overPaid(`${at}.amount`, `Only ${fromPaisa(Math.max(0, due))} still owed`);
        continue;
      }
      const b = await Bill.findById(a.docId, { billNo: 1, supplier: 1, date: 1, total: 1, paidAmount: 1, status: 1 }).session(session).lean();
      if (!b || String(b.supplier) !== String(supplier._id)) throw fieldError(`${at}.docId`, 'This bill is not from this supplier');
      if (b.status === 'VOIDED') throw fieldError(`${at}.amount`, `${b.billNo} is voided`);
      if (input.date < b.date) throw fieldError('date', `The payment can’t be dated before ${b.billNo}`);
      const due = b.total - b.paidAmount;
      if (a.amount > due) throw overPaid(`${at}.amount`, `Only ${fromPaisa(due)} still owed on ${b.billNo}`);
      const paid = b.paidAmount + a.amount;
      const res = await Bill.updateOne({ _id: b._id, status: 'ACTIVE', paidAmount: b.paidAmount }, { $set: { paidAmount: paid, paymentStatus: paymentStatus(b.total, paid) } }, { session });
      if (res.modifiedCount !== 1) throw new AppError('OVER_PAYMENT', `${b.billNo} was just paid by someone else. Reload and try again.`);
    }

    await Payment.create(
      [
        {
          _id,
          paymentNo,
          direction: 'OUT',
          partyType: 'SUPPLIER',
          party: supplier._id,
          date: input.date,
          method: input.method,
          amount: input.amount,
          reference: input.reference,
          note: input.note,
          allocations: input.allocations.map((a) => ({ docType: a.docType, docId: oid(a.docId), amount: a.amount })),
          createdBy: actor.id,
        },
      ],
      { session },
    );
    if (input.method === 'CREDIT_BALANCE') {
      const left = await advanceOf(supplier._id, session);
      if (left < 0) throw overPaid('amount', `Only ${fromPaisa(Math.max(0, left + input.amount))} of advance to use`);
    } else {
      await ledger.post(
        [{ partyType: 'SUPPLIER', party: supplier._id, kind: 'PAYMENT_OUT', debit: input.amount, date: input.date, ref: { type: 'PAYMENT', id: _id, no: paymentNo }, note: input.note }],
        session,
        actor.id,
      );
    }
    const allocated = input.allocations.reduce((s, a) => s + a.amount, 0);
    await audit.record(
      { actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { paymentNo, supplier: supplier.code, method: input.method, amount: fromPaisa(input.amount), allocated: fromPaisa(allocated) } },
      session,
    );
    return _id;
  });
  return get(String(id));
}

/** FR-B1-06: money from a customer, against invoices and/or the opening due; the rest is credit. */
async function receive(input: CreateReceiptInput, actor: Actor): Promise<PaymentView> {
  const id = await withTx(async (session) => {
    const customer = await Customer.findById(input.customerId, { code: 1, openingDue: 1 }).session(session).lean();
    if (!customer) throw fieldError('customerId', 'This customer was not found');
    // Every receipt writes the customer, so two receipts using the same credit can't both commit.
    await Customer.updateOne({ _id: customer._id }, { $currentDate: { updatedAt: true } }, { session });
    const _id = new mongoose.Types.ObjectId();
    const paymentNo = await nextDocNumber('EMR', input.date.slice(0, 4), session);
    const touchedOrders = new Set<string>();

    for (const [i, a] of input.allocations.entries()) {
      const at = `allocations.${String(i)}`;
      if (a.docType === 'OPENING') {
        if (a.docId !== String(customer._id)) throw fieldError(`${at}.docId`, 'This opening due is another customer’s');
        if (!(await isLocked(session))) throw fieldError(`${at}.amount`, 'Lock the opening balance before taking payment of the opening due');
        const due = customer.openingDue - (await customerOpeningPaidOf(customer._id, session));
        if (a.amount > due) throw overPaid(`${at}.amount`, `Only ${fromPaisa(Math.max(0, due))} still owed`);
        continue;
      }
      const inv = await EngInvoice.findById(a.docId, { invoiceNo: 1, customer: 1, order: 1, date: 1, total: 1, paidAmount: 1, status: 1 }).session(session).lean();
      if (!inv || String(inv.customer) !== String(customer._id)) throw fieldError(`${at}.docId`, 'This invoice is not this customer’s');
      if (inv.status === 'VOIDED') throw fieldError(`${at}.amount`, `${inv.invoiceNo} is voided`);
      if (input.date < inv.date) throw fieldError('date', `The payment can’t be dated before ${inv.invoiceNo}`);
      const due = inv.total - inv.paidAmount;
      if (a.amount > due) throw overPaid(`${at}.amount`, `Only ${fromPaisa(due)} still owed on ${inv.invoiceNo}`);
      const paid = inv.paidAmount + a.amount;
      const res = await EngInvoice.updateOne(
        { _id: inv._id, status: 'ACTIVE', paidAmount: inv.paidAmount },
        { $set: { paidAmount: paid, paymentStatus: paymentStatus(inv.total, paid) } },
        { session },
      );
      if (res.modifiedCount !== 1) throw new AppError('OVER_PAYMENT', `${inv.invoiceNo} was just paid by someone else. Reload and try again.`);
      touchedOrders.add(String(inv.order));
    }

    await Payment.create(
      [
        {
          _id,
          paymentNo,
          direction: 'IN',
          partyType: 'CUSTOMER',
          party: customer._id,
          date: input.date,
          method: input.method,
          amount: input.amount,
          reference: input.reference,
          note: input.note,
          allocations: input.allocations.map((a) => ({ docType: a.docType, docId: oid(a.docId), amount: a.amount })),
          createdBy: actor.id,
        },
      ],
      { session },
    );
    if (input.method === 'CREDIT_BALANCE') {
      const left = await creditOf(customer._id, session);
      if (left < 0) throw overPaid('amount', `Only ${fromPaisa(Math.max(0, left + input.amount))} of credit to use`);
    } else {
      await ledger.post(
        [{ partyType: 'CUSTOMER', party: customer._id, kind: 'PAYMENT_IN', credit: input.amount, date: input.date, ref: { type: 'PAYMENT', id: _id, no: paymentNo }, note: input.note }],
        session,
        actor.id,
      );
    }
    for (const o of touchedOrders) await orders.refreshSettled(oid(o), session);
    const allocated = input.allocations.reduce((s, a) => s + a.amount, 0);
    await audit.record(
      { actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { paymentNo, customer: customer.code, method: input.method, amount: fromPaisa(input.amount), allocated: fromPaisa(allocated) } },
      session,
    );
    return _id;
  });
  return get(String(id));
}

// ---------- void ----------
/**
 * Invoices and bills it paid become due again (an order leaves Paid) and its ledger entry is
 * reversed. Blocked when a CREDIT_BALANCE payment has already used the advance or credit it left.
 */
export async function voidPayment(paymentId: string, input: PaymentVoidInput, actor: Actor): Promise<PaymentView> {
  await withTx(async (session) => {
    const p = await Payment.findById(paymentId).session(session).lean();
    if (!p) throw notFound('Payment');
    if (p.status === 'VOIDED') throw new AppError('BUSINESS_RULE', 'This payment is already voided.');
    const out = p.direction === 'OUT';
    if (out) await Supplier.updateOne({ _id: p.party }, { $currentDate: { updatedAt: true } }, { session });
    else await Customer.updateOne({ _id: p.party }, { $currentDate: { updatedAt: true } }, { session });
    const res = await Payment.updateOne({ _id: p._id, status: 'ACTIVE' }, { $set: { status: 'VOIDED', void: { reason: input.reason, by: oid(actor.id), at: new Date() } } }, { session });
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', 'This payment is already voided.');

    const touchedOrders = new Set<string>();
    for (const a of p.allocations) {
      if (a.docType === 'BILL') {
        const b = await Bill.findById(a.docId, { total: 1, paidAmount: 1 }).session(session).lean();
        if (!b) continue;
        const paid = Math.max(0, b.paidAmount - a.amount);
        await Bill.updateOne({ _id: b._id }, { $set: { paidAmount: paid, paymentStatus: paymentStatus(b.total, paid) } }, { session });
      } else if (a.docType === 'ENG_INVOICE') {
        const inv = await EngInvoice.findById(a.docId, { order: 1, total: 1, paidAmount: 1 }).session(session).lean();
        if (!inv) continue;
        const paid = Math.max(0, inv.paidAmount - a.amount);
        await EngInvoice.updateOne({ _id: inv._id }, { $set: { paidAmount: paid, paymentStatus: paymentStatus(inv.total, paid) } }, { session });
        touchedOrders.add(String(inv.order));
      }
    }
    if (p.method !== 'CREDIT_BALANCE') await ledger.reverse({ type: 'PAYMENT', id: p._id }, { date: todayBizDate(), note: input.reason }, session, actor.id);
    if (out && (await advanceOf(p.party, session)) < 0) {
      throw new AppError('BUSINESS_RULE', 'The advance from this payment has already been used. Void the payment that used it first.');
    }
    if (!out && (await creditOf(p.party, session)) < 0) {
      throw new AppError('BUSINESS_RULE', 'The credit from this receipt has already been used. Void the receipt that used it first.');
    }
    for (const o of touchedOrders) await orders.refreshSettled(oid(o), session);
    await audit.record(
      { actor: actor.id, action: 'VOID', entity: ENTITY, entityId: p._id, reason: input.reason, before: { paymentNo: p.paymentNo, method: p.method, amount: fromPaisa(p.amount) } },
      session,
    );
  });
  return get(paymentId);
}

// ---------- reading ----------
type PartyHead = { _id: Types.ObjectId; code: string; name: string };
type PaymentRow = PaymentDoc & { _id: Types.ObjectId };

function listItem(p: PaymentRow, party: PartyHead | undefined): PaymentListItem {
  const allocated = p.allocations.reduce((s, a) => s + a.amount, 0);
  return {
    id: String(p._id),
    paymentNo: p.paymentNo,
    date: p.date,
    direction: p.direction,
    partyType: p.partyType,
    party: party
      ? { id: String(party._id), code: party.code, name: party.name }
      : { id: String(p.party), code: '?', name: p.partyType === 'CUSTOMER' ? 'Unknown customer' : 'Unknown supplier' },
    method: p.method,
    amount: fromPaisa(p.amount),
    allocated: fromPaisa(allocated),
    unallocated: fromPaisa(p.amount - allocated),
    reference: p.reference,
    status: p.status,
  };
}

async function partiesOf(rows: readonly PaymentRow[]): Promise<Map<string, PartyHead>> {
  const ids = (type: 'CUSTOMER' | 'SUPPLIER') => rows.filter((r) => r.partyType === type).map((r) => r.party);
  const [suppliers, customers] = await Promise.all([
    Supplier.find({ _id: { $in: ids('SUPPLIER') } }, { code: 1, name: 1 }).lean(),
    Customer.find({ _id: { $in: ids('CUSTOMER') } }, { code: 1, name: 1 }).lean(),
  ]);
  return new Map([...suppliers, ...customers].map((x) => [String(x._id), x]));
}

/** One direction, newest first. `q` matches the start of the payment number or the reference. */
export async function list(q: PaymentListQuery): Promise<{ rows: PaymentListItem[]; total: number }> {
  const filter: Record<string, unknown> = { direction: q.direction, partyType: q.direction === 'OUT' ? 'SUPPLIER' : 'CUSTOMER' };
  if (q.direction === 'OUT' && q.supplierId) filter.party = oid(q.supplierId);
  if (q.direction === 'IN' && q.customerId) filter.party = oid(q.customerId);
  if (q.method) filter.method = q.method;
  if (q.status) filter.status = q.status;
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.q) {
    const text = escapeRegex(q.q);
    filter.$or = [{ paymentNo: new RegExp(`^${text.toUpperCase()}`) }, { reference: new RegExp(`^${text}`, 'i') }];
  }
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([Payment.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(), Payment.countDocuments(filter)]);
  const byId = await partiesOf(rows);
  return { rows: rows.map((r) => listItem(r, byId.get(String(r.party)))), total };
}

export async function get(id: string): Promise<PaymentView> {
  const p = await Payment.findById(id).lean();
  if (!p) throw notFound('Payment');
  const idsOf = (type: string) => p.allocations.filter((a) => a.docType === type).map((a) => a.docId);
  const [parties, invoices, bills, users] = await Promise.all([
    partiesOf([p]),
    EngInvoice.find({ _id: { $in: idsOf('ENG_INVOICE') } }, { invoiceNo: 1, date: 1 }).lean(),
    Bill.find({ _id: { $in: idsOf('BILL') } }, { billNo: 1, date: 1 }).lean(),
    User.find({ _id: { $in: [p.createdBy, p.void?.by].filter((u) => u) } }, { name: 1 }).lean(),
  ]);
  const docById = new Map<string, { no: string; date: string }>([
    ...invoices.map((x) => [String(x._id), { no: x.invoiceNo, date: x.date }] as const),
    ...bills.map((x) => [String(x._id), { no: x.billNo, date: x.date }] as const),
  ]);
  const nameOf = (u: Types.ObjectId | null | undefined): string | null => (u ? (users.find((x) => String(x._id) === String(u))?.name ?? null) : null);
  return {
    ...listItem(p, parties.get(String(p.party))),
    note: p.note,
    allocations: p.allocations.map((a) => {
      const doc = docById.get(String(a.docId));
      return { docType: a.docType, docId: String(a.docId), no: a.docType === 'OPENING' ? OPENING_LABEL[p.partyType] : (doc?.no ?? '?'), date: doc?.date ?? null, amount: fromPaisa(a.amount) };
    }),
    void: p.void ? { reason: p.void.reason, by: nameOf(p.void.by) ?? 'Unknown', at: p.void.at.toISOString() } : null,
    createdBy: nameOf(p.createdBy),
    createdAt: p.createdAt.toISOString(),
  };
}
