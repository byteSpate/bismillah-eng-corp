/**
 * Supplier payments (prd.md FR-A3-04/05, schema.md §6, trd.md §6.4 `/payments`, app-flow.md §4.2a).
 * A payment out is a voucher `PV-…`. Money handed over posts a PAYMENT_OUT ledger debit; what it
 * isn't allocated to (purchases, the opening payable) is a supplier advance. Using an advance is a
 * CREDIT_BALANCE payment: fully allocated, no ledger entry, because the balance already counts it
 * (owner's choice 2026-12-12). Voiding reverses all of it.
 *
 * Payments in (FR-A4-06) mirror this for customers: a money receipt `MR-…` posts a PAYMENT_IN
 * ledger credit; what it isn't allocated to (sales, the opening due) is customer credit, used by a
 * CREDIT_BALANCE receipt. Receipts taken at the POS are the same documents.
 *
 * advance = Σ money paid (active, not CREDIT_BALANCE) − Σ allocated to the opening payable
 *           − Σ paidAmount of active purchases.
 * credit  = Σ money received (active, not CREDIT_BALANCE) − Σ allocated to the opening due
 *           − Σ paidAmount of active sales and exchanges + Σ what active exchanges owe the customer
 *           − Σ refunds requested or approved (M2 exchanges: a pending refund holds its credit).
 * Payments allocated to a voided purchase stay, so they become advance (owner's choice 2026-12-10).
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { paymentStatus } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type { CreatePaymentInput, CreateReceiptInput, CustomerDues, PaymentInput, PaymentListItem, PaymentListQuery, PaymentView, SupplierDues } from '@shared/schemas/payments';
import type { VoidInput } from '@shared/schemas/purchases';
import { fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Customer } from '../customers/customer.model';
import * as ledger from '../ledger/ledger.service';
import { isLocked } from '../opening/opening.service';
import { Exchange } from '../exchanges/exchange.model';
import { Purchase } from '../purchases/purchase.model';
import { Refund } from '../refunds/refund.model';
import { Sale } from '../sales/sale.model';
import { Supplier } from '../suppliers/supplier.model';
import { User } from '../users/user.model';
import { Payment, type PaymentDoc } from './payment.model';

const ENTITY = 'Payment';
const OPENING_LABEL = { SUPPLIER: 'Opening payable', CUSTOMER: 'Opening due' } as const;
const yearOf = (bizDate: string): string => bizDate.slice(0, 4);
const oid = (id: string | Types.ObjectId): Types.ObjectId => new mongoose.Types.ObjectId(String(id));
const fieldError = (path: string, message: string): AppError =>
  new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);

// ---------- what is owed and what is paid ahead ----------
type Summed = 'payments' | 'purchases' | 'sales' | 'exchanges' | 'refunds';
function aggregateOn(model: Summed, pipeline: mongoose.PipelineStage[]): mongoose.Aggregate<{ n: number }[]> {
  switch (model) {
    case 'payments':
      return Payment.aggregate<{ n: number }>(pipeline);
    case 'purchases':
      return Purchase.aggregate<{ n: number }>(pipeline);
    case 'sales':
      return Sale.aggregate<{ n: number }>(pipeline);
    case 'exchanges':
      return Exchange.aggregate<{ n: number }>(pipeline);
    case 'refunds':
      return Refund.aggregate<{ n: number }>(pipeline);
  }
}
async function sum(pipeline: mongoose.PipelineStage[], model: Summed, session?: ClientSession): Promise<number> {
  const run = aggregateOn(model, pipeline);
  const [row] = await run.session(session ?? null);
  return row?.n ?? 0;
}
const supplierPayments = (supplier: Types.ObjectId) => ({ status: 'ACTIVE', direction: 'OUT', partyType: 'SUPPLIER', party: supplier });
const customerPayments = (customer: Types.ObjectId) => ({ status: 'ACTIVE', direction: 'IN', partyType: 'CUSTOMER', party: customer });

/** Σ active allocations to the supplier's opening payable, in paisa. */
export async function openingPaidOf(supplierId: string | Types.ObjectId, session?: ClientSession): Promise<number> {
  const supplier = oid(supplierId);
  return sum(
    [
      { $match: { ...supplierPayments(supplier), 'allocations.docType': 'OPENING' } },
      { $unwind: '$allocations' },
      { $match: { 'allocations.docType': 'OPENING' } },
      { $group: { _id: null, n: { $sum: '$allocations.amount' } } },
    ],
    'payments',
    session,
  );
}

/** Money paid to the supplier and not allocated to anything still owed, in paisa. */
export async function advanceOf(supplierId: string | Types.ObjectId, session?: ClientSession): Promise<number> {
  const supplier = oid(supplierId);
  const money = await sum(
    [{ $match: { ...supplierPayments(supplier), method: { $ne: 'CREDIT_BALANCE' } } }, { $group: { _id: null, n: { $sum: '$amount' } } }],
    'payments',
    session,
  );
  const opening = await openingPaidOf(supplier, session);
  const purchases = await sum([{ $match: { supplier, status: 'ACTIVE' } }, { $group: { _id: null, n: { $sum: '$paidAmount' } } }], 'purchases', session);
  return money - opening - purchases;
}

/** FR-A3-04: what a supplier can be paid against (GET /payments/dues). */
export async function dues(supplierId: string): Promise<SupplierDues> {
  const supplier = await Supplier.findById(supplierId, { code: 1, name: 1, isActive: 1, balance: 1, openingPayable: 1 }).lean();
  if (!supplier) throw notFound('Supplier');
  const [advance, openingPaid, locked, open] = await Promise.all([
    advanceOf(supplier._id),
    openingPaidOf(supplier._id),
    isLocked(),
    Purchase.find(
      { supplier: supplier._id, status: 'ACTIVE', $expr: { $lt: ['$paidAmount', '$total'] } },
      { purchaseNo: 1, date: 1, supplierInvoiceNo: 1, total: 1, paidAmount: 1 },
    )
      .sort({ date: 1, createdAt: 1, _id: 1 })
      .lean(),
  ]);
  const openingDue = supplier.openingPayable - openingPaid;
  return {
    supplier: { id: String(supplier._id), code: supplier.code, name: supplier.name, isActive: supplier.isActive },
    balance: fromPaisa(supplier.balance),
    advance: fromPaisa(Math.max(0, advance)),
    opening: locked && openingDue > 0 ? { payable: fromPaisa(supplier.openingPayable), paid: fromPaisa(openingPaid), due: fromPaisa(openingDue) } : null,
    purchases: open.map((p) => ({
      id: String(p._id),
      purchaseNo: p.purchaseNo,
      date: p.date,
      supplierInvoiceNo: p.supplierInvoiceNo,
      total: fromPaisa(p.total),
      paidAmount: fromPaisa(p.paidAmount),
      due: fromPaisa(p.total - p.paidAmount),
    })),
  };
}

/** Σ active allocations to the customer's opening due, in paisa. */
export async function customerOpeningPaidOf(customerId: string | Types.ObjectId, session?: ClientSession): Promise<number> {
  const customer = oid(customerId);
  return sum(
    [
      { $match: { ...customerPayments(customer), 'allocations.docType': 'OPENING' } },
      { $unwind: '$allocations' },
      { $match: { 'allocations.docType': 'OPENING' } },
      { $group: { _id: null, n: { $sum: '$allocations.amount' } } },
    ],
    'payments',
    session,
  );
}

/** Money received from the customer and not allocated to anything still owed (their credit), in paisa. */
export async function creditOf(customerId: string | Types.ObjectId, session?: ClientSession): Promise<number> {
  const customer = oid(customerId);
  const money = await sum(
    [{ $match: { ...customerPayments(customer), method: { $ne: 'CREDIT_BALANCE' } } }, { $group: { _id: null, n: { $sum: '$amount' } } }],
    'payments',
    session,
  );
  const opening = await customerOpeningPaidOf(customer, session);
  const sales = await sum([{ $match: { customer, status: 'ACTIVE' } }, { $group: { _id: null, n: { $sum: '$paidAmount' } } }], 'sales', session);
  const exchanges = await sum(
    [
      { $match: { customer, status: 'ACTIVE' } },
      { $group: { _id: null, n: { $sum: { $subtract: [{ $max: [{ $multiply: ['$difference', -1] }, 0] }, '$paidAmount'] } } } },
    ],
    'exchanges',
    session,
  );
  const refunds = await sum(
    [{ $match: { customer, status: { $in: ['REQUESTED', 'APPROVED'] } } }, { $group: { _id: null, n: { $sum: '$amount' } } }],
    'refunds',
    session,
  );
  return money - opening - sales + exchanges - refunds;
}

/** FR-A4-06: what a customer can pay against (GET /payments/customer-dues). */
export async function customerDues(customerId: string): Promise<CustomerDues> {
  const customer = await Customer.findById(customerId, { code: 1, name: 1, phone: 1, isActive: 1, balance: 1, openingDue: 1 }).lean();
  if (!customer) throw notFound('Customer');
  const [credit, openingPaid, locked, open, owing] = await Promise.all([
    creditOf(customer._id),
    customerOpeningPaidOf(customer._id),
    isLocked(),
    Sale.find({ customer: customer._id, status: 'ACTIVE', $expr: { $lt: ['$paidAmount', '$total'] } }, { saleNo: 1, date: 1, total: 1, paidAmount: 1 })
      .sort({ date: 1, createdAt: 1, _id: 1 })
      .lean(),
    Exchange.find({ customer: customer._id, status: 'ACTIVE', $expr: { $lt: ['$paidAmount', '$difference'] } }, { exchangeNo: 1, date: 1, difference: 1, paidAmount: 1 })
      .sort({ date: 1, createdAt: 1, _id: 1 })
      .lean(),
  ]);
  const openingLeft = customer.openingDue - openingPaid;
  return {
    customer: { id: String(customer._id), code: customer.code, name: customer.name, phone: customer.phone ?? null, isActive: customer.isActive },
    balance: fromPaisa(customer.balance),
    credit: fromPaisa(Math.max(0, credit)),
    opening: locked && openingLeft > 0 ? { due: fromPaisa(customer.openingDue), paid: fromPaisa(openingPaid), left: fromPaisa(openingLeft) } : null,
    sales: open.map((x) => ({ id: String(x._id), saleNo: x.saleNo, date: x.date, total: fromPaisa(x.total), paidAmount: fromPaisa(x.paidAmount), due: fromPaisa(x.total - x.paidAmount) })),
    exchanges: owing.map((x) => ({
      id: String(x._id),
      exchangeNo: x.exchangeNo,
      date: x.date,
      total: fromPaisa(x.difference),
      paidAmount: fromPaisa(x.paidAmount),
      due: fromPaisa(x.difference - x.paidAmount),
    })),
  };
}

// ---------- create ----------
/** POST /payments: a supplier voucher (OUT) or a customer money receipt (IN). */
export async function record(input: PaymentInput, actor: Actor): Promise<PaymentView> {
  return input.direction === 'OUT' ? create(input, actor) : receive(input, actor);
}

/**
 * FR-A3-04: a payment to a supplier, allocated to purchases and/or the opening payable; the rest is
 * an advance. CREDIT_BALANCE uses an advance instead of new money.
 */
export async function create(input: CreatePaymentInput, actor: Actor): Promise<PaymentView> {
  const id = await withTx(async (session) => {
    const supplier = await Supplier.findById(input.supplierId, { code: 1, openingPayable: 1 }).session(session).lean();
    if (!supplier) throw notFound('Supplier');
    // Every payment writes the supplier, so two payments using the same advance can't both commit.
    await Supplier.updateOne({ _id: supplier._id }, { $currentDate: { updatedAt: true } }, { session });

    const _id = new mongoose.Types.ObjectId();
    const paymentNo = await nextDocNumber('PV', yearOf(input.date), session);

    for (const [i, a] of input.allocations.entries()) {
      const path = `allocations.${String(i)}.amount`;
      if (a.docType === 'OPENING') {
        if (a.docId !== String(supplier._id)) throw fieldError(`allocations.${String(i)}.docId`, 'This opening payable is another supplier’s');
        if (!(await isLocked(session))) throw fieldError(path, 'Lock the opening balance before paying the opening payable');
        const due = supplier.openingPayable - (await openingPaidOf(supplier._id, session));
        if (a.amount > due) throw new AppError('OVER_PAYMENT', 'That is more than is still owed.', [{ path, message: `Only ${fromPaisa(Math.max(0, due))} still owed` }]);
        continue;
      }
      const p = await Purchase.findById(a.docId, { purchaseNo: 1, supplier: 1, date: 1, total: 1, paidAmount: 1, status: 1 }).session(session).lean();
      if (!p || String(p.supplier) !== String(supplier._id)) throw fieldError(`allocations.${String(i)}.docId`, 'This purchase is not from this supplier');
      if (p.status === 'VOIDED') throw fieldError(path, `${p.purchaseNo} is voided`);
      if (input.date < p.date) throw fieldError('date', `The payment can’t be dated before ${p.purchaseNo}`);
      const due = p.total - p.paidAmount;
      if (a.amount > due) throw new AppError('OVER_PAYMENT', 'That is more than is still owed.', [{ path, message: `Only ${fromPaisa(due)} still owed on ${p.purchaseNo}` }]);
      const paid = p.paidAmount + a.amount;
      const res = await Purchase.updateOne(
        { _id: p._id, status: 'ACTIVE', paidAmount: p.paidAmount },
        { $set: { paidAmount: paid, paymentStatus: paymentStatus(p.total, paid) } },
        { session },
      );
      if (res.modifiedCount !== 1) throw new AppError('OVER_PAYMENT', `${p.purchaseNo} was just paid by someone else. Reload and try again.`);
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
      // Purchases and this voucher now count its allocations, so the advance left must not go below 0.
      const left = await advanceOf(supplier._id, session);
      if (left < 0) {
        throw new AppError('OVER_PAYMENT', 'That is more than the supplier’s advance.', [
          { path: 'amount', message: `Only ${fromPaisa(Math.max(0, left + input.amount))} of advance to use` },
        ]);
      }
    }

    if (input.method !== 'CREDIT_BALANCE') {
      await ledger.post(
        [{ partyType: 'SUPPLIER', party: supplier._id, kind: 'PAYMENT_OUT', debit: input.amount, date: input.date, ref: { type: 'PAYMENT', id: _id, no: paymentNo }, note: input.note }],
        session,
        actor.id,
      );
    }
    const allocated = input.allocations.reduce((s, a) => s + a.amount, 0);
    await audit.record(
      { actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { paymentNo, supplier: supplier.code, method: input.method, amount: input.amount, allocated } },
      session,
    );
    return _id;
  });
  return get(String(id));
}

/** Puts `amount` of a receipt against what the customer still owes on an exchange (conditional update). */
async function payExchange(docId: string, amount: number, customer: Types.ObjectId, date: string, at: string, session: ClientSession): Promise<void> {
  const x = await Exchange.findById(docId, { exchangeNo: 1, customer: 1, date: 1, difference: 1, paidAmount: 1, status: 1 }).session(session).lean();
  if (!x || String(x.customer) !== String(customer)) throw fieldError(`${at}.docId`, 'This exchange is not this customer’s');
  if (x.status === 'VOIDED') throw fieldError(`${at}.amount`, `${x.exchangeNo} is voided`);
  if (date < x.date) throw fieldError('date', `The payment can’t be dated before ${x.exchangeNo}`);
  const due = Math.max(0, x.difference) - x.paidAmount;
  if (amount > due) throw new AppError('OVER_PAYMENT', 'That is more than is still owed.', [{ path: `${at}.amount`, message: `Only ${fromPaisa(Math.max(0, due))} still owed on ${x.exchangeNo}` }]);
  const paid = x.paidAmount + amount;
  const res = await Exchange.updateOne(
    { _id: x._id, status: 'ACTIVE', paidAmount: x.paidAmount },
    { $set: { paidAmount: paid, paymentStatus: paymentStatus(x.difference, paid) } },
    { session },
  );
  if (res.modifiedCount !== 1) throw new AppError('OVER_PAYMENT', `${x.exchangeNo} was just paid by someone else. Reload and try again.`);
}

/**
 * FR-A4-06: money from a customer, allocated to sales and/or the opening due; the rest is credit.
 * CREDIT_BALANCE uses that credit instead of new money.
 */
export async function receive(input: CreateReceiptInput, actor: Actor): Promise<PaymentView> {
  const id = await withTx(async (session) => {
    const customer = await Customer.findById(input.customerId, { code: 1, openingDue: 1 }).session(session).lean();
    if (!customer) throw notFound('Customer');
    // Every receipt writes the customer, so two receipts using the same credit can't both commit.
    await Customer.updateOne({ _id: customer._id }, { $currentDate: { updatedAt: true } }, { session });

    const _id = new mongoose.Types.ObjectId();
    const paymentNo = await nextDocNumber('MR', yearOf(input.date), session);

    for (const [i, a] of input.allocations.entries()) {
      const path = `allocations.${String(i)}.amount`;
      if (a.docType === 'OPENING') {
        if (a.docId !== String(customer._id)) throw fieldError(`allocations.${String(i)}.docId`, 'This opening due is another customer’s');
        if (!(await isLocked(session))) throw fieldError(path, 'Lock the opening balance before taking payment of the opening due');
        const due = customer.openingDue - (await customerOpeningPaidOf(customer._id, session));
        if (a.amount > due) throw new AppError('OVER_PAYMENT', 'That is more than is still owed.', [{ path, message: `Only ${fromPaisa(Math.max(0, due))} still owed` }]);
        continue;
      }
      if (a.docType === 'EXCHANGE') {
        await payExchange(a.docId, a.amount, customer._id, input.date, `allocations.${String(i)}`, session);
        continue;
      }
      const sale = await Sale.findById(a.docId, { saleNo: 1, customer: 1, date: 1, total: 1, paidAmount: 1, status: 1 }).session(session).lean();
      if (!sale || String(sale.customer) !== String(customer._id)) throw fieldError(`allocations.${String(i)}.docId`, 'This sale is not to this customer');
      if (sale.status === 'VOIDED') throw fieldError(path, `${sale.saleNo} is voided`);
      if (input.date < sale.date) throw fieldError('date', `The payment can’t be dated before ${sale.saleNo}`);
      const due = sale.total - sale.paidAmount;
      if (a.amount > due) throw new AppError('OVER_PAYMENT', 'That is more than is still owed.', [{ path, message: `Only ${fromPaisa(due)} still owed on ${sale.saleNo}` }]);
      const paid = sale.paidAmount + a.amount;
      const res = await Sale.updateOne(
        { _id: sale._id, status: 'ACTIVE', paidAmount: sale.paidAmount },
        { $set: { paidAmount: paid, paymentStatus: paymentStatus(sale.total, paid) } },
        { session },
      );
      if (res.modifiedCount !== 1) throw new AppError('OVER_PAYMENT', `${sale.saleNo} was just paid by someone else. Reload and try again.`);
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
      if (left < 0) {
        throw new AppError('OVER_PAYMENT', 'That is more than the customer’s credit.', [
          { path: 'amount', message: `Only ${fromPaisa(Math.max(0, left + input.amount))} of credit to use` },
        ]);
      }
    } else {
      await ledger.post(
        [{ partyType: 'CUSTOMER', party: customer._id, kind: 'PAYMENT_IN', credit: input.amount, date: input.date, ref: { type: 'PAYMENT', id: _id, no: paymentNo }, note: input.note }],
        session,
        actor.id,
      );
    }
    const allocated = input.allocations.reduce((s, a) => s + a.amount, 0);
    await audit.record(
      { actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { paymentNo, customer: customer.code, method: input.method, amount: input.amount, allocated } },
      session,
    );
    return _id;
  });
  return get(String(id));
}

// ---------- void ----------
/**
 * Voids a payment: documents it paid become due again and its ledger entry is reversed. Blocked
 * when a CREDIT_BALANCE payment has already used the money it left over, and for a walk-in's
 * receipt (void the sale instead: a walk-in can't owe).
 */
export async function voidPayment(paymentId: string, input: VoidInput, actor: Actor): Promise<PaymentView> {
  await withTx(async (session) => {
    const pay = await Payment.findById(paymentId).session(session).lean();
    if (!pay) throw notFound('Payment');
    if (pay.status === 'VOIDED') throw new AppError('BUSINESS_RULE', 'This payment is already voided.');
    if (pay.allocations.some((a) => a.docType === 'REFUND')) throw new AppError('BUSINESS_RULE', 'A refund voucher can’t be voided: the money has been handed back.');
    if (!pay.party) throw new AppError('BUSINESS_RULE', 'This is a walk-in’s receipt. Void the sale or exchange instead.');
    const party = pay.party;
    const out = pay.direction === 'OUT';
    if (out) await Supplier.updateOne({ _id: party }, { $currentDate: { updatedAt: true } }, { session });
    else await Customer.updateOne({ _id: party }, { $currentDate: { updatedAt: true } }, { session });

    const res = await Payment.updateOne(
      { _id: pay._id, status: 'ACTIVE' },
      { $set: { status: 'VOIDED', void: { reason: input.reason, by: oid(actor.id), at: new Date() } } },
      { session },
    );
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', 'This payment is already voided.');
    for (const a of pay.allocations) {
      if (a.docType === 'PURCHASE') {
        const p = await Purchase.findById(a.docId, { total: 1, paidAmount: 1 }).session(session).lean();
        if (!p) continue;
        const paid = Math.max(0, p.paidAmount - a.amount);
        await Purchase.updateOne({ _id: p._id }, { $set: { paidAmount: paid, paymentStatus: paymentStatus(p.total, paid) } }, { session });
      } else if (a.docType === 'SALE') {
        const sale = await Sale.findById(a.docId, { total: 1, paidAmount: 1, status: 1 }).session(session).lean();
        if (!sale || sale.status === 'VOIDED') continue;
        const paid = Math.max(0, sale.paidAmount - a.amount);
        await Sale.updateOne({ _id: sale._id }, { $set: { paidAmount: paid, paymentStatus: paymentStatus(sale.total, paid) } }, { session });
      } else if (a.docType === 'EXCHANGE') {
        const x = await Exchange.findById(a.docId, { difference: 1, paidAmount: 1, status: 1 }).session(session).lean();
        if (!x || x.status === 'VOIDED') continue;
        const paid = Math.max(0, x.paidAmount - a.amount);
        await Exchange.updateOne({ _id: x._id }, { $set: { paidAmount: paid, paymentStatus: paymentStatus(Math.max(0, x.difference), paid) } }, { session });
      }
    }
    if (pay.method !== 'CREDIT_BALANCE') {
      await ledger.reverse({ type: 'PAYMENT', id: pay._id }, { date: todayBizDate(), note: input.reason }, session, actor.id);
    }
    if (out && (await advanceOf(party, session)) < 0) {
      throw new AppError('BUSINESS_RULE', 'The advance from this payment has already been used. Void the advance payment that used it first.');
    }
    if (!out && (await creditOf(party, session)) < 0) {
      throw new AppError('BUSINESS_RULE', 'The credit from this receipt has already been used. Void the receipt that used it first.');
    }
    await audit.record(
      { actor: actor.id, action: 'VOID', entity: ENTITY, entityId: pay._id, reason: input.reason, before: { paymentNo: pay.paymentNo, method: pay.method, amount: pay.amount } },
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
    party: p.party
      ? party
        ? { id: String(party._id), code: party.code, name: party.name }
        : { id: String(p.party), code: '?', name: p.partyType === 'CUSTOMER' ? 'Unknown customer' : 'Unknown supplier' }
      : null,
    method: p.method,
    amount: fromPaisa(p.amount),
    allocated: fromPaisa(allocated),
    unallocated: fromPaisa(p.amount - allocated),
    reference: p.reference,
    status: p.status,
  };
}

async function partiesOf(rows: readonly PaymentRow[]): Promise<Map<string, PartyHead>> {
  const ids = (type: 'CUSTOMER' | 'SUPPLIER') => rows.flatMap((r) => (r.party && r.partyType === type ? [r.party] : []));
  const [suppliers, customers] = await Promise.all([
    Supplier.find({ _id: { $in: ids('SUPPLIER') } }, { code: 1, name: 1 }).lean(),
    Customer.find({ _id: { $in: ids('CUSTOMER') } }, { code: 1, name: 1 }).lean(),
  ]);
  return new Map([...suppliers, ...customers].map((x) => [String(x._id), x]));
}

/** Payments of one direction, newest first. `q` matches the start of the payment number or the reference. */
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
  const [rows, total] = await Promise.all([
    Payment.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Payment.countDocuments(filter),
  ]);
  const byId = await partiesOf(rows);
  return { rows: rows.map((r) => listItem(r, r.party ? byId.get(String(r.party)) : undefined)), total };
}

export async function get(id: string): Promise<PaymentView> {
  const p = await Payment.findById(id).lean();
  if (!p) throw notFound('Payment');
  const idsOf = (type: string) => p.allocations.filter((a) => a.docType === type).map((a) => a.docId);
  const [parties, purchases, sales, exchanges, refunds, users] = await Promise.all([
    partiesOf([p]),
    Purchase.find({ _id: { $in: idsOf('PURCHASE') } }, { purchaseNo: 1, date: 1 }).lean(),
    Sale.find({ _id: { $in: idsOf('SALE') } }, { saleNo: 1, date: 1 }).lean(),
    Exchange.find({ _id: { $in: idsOf('EXCHANGE') } }, { exchangeNo: 1, date: 1 }).lean(),
    Refund.find({ _id: { $in: idsOf('REFUND') } }, { refundNo: 1 }).lean(),
    User.find({ _id: { $in: [p.createdBy, p.void?.by].filter((u) => u) } }, { name: 1 }).lean(),
  ]);
  const docById = new Map<string, { no: string; date: string }>([
    ...purchases.map((x) => [String(x._id), { no: x.purchaseNo, date: x.date }] as const),
    ...sales.map((x) => [String(x._id), { no: x.saleNo, date: x.date }] as const),
    ...exchanges.map((x) => [String(x._id), { no: x.exchangeNo, date: x.date }] as const),
    ...refunds.map((x) => [String(x._id), { no: x.refundNo, date: p.date }] as const),
  ]);
  const nameOf = (u: Types.ObjectId | null | undefined): string | null => (u ? (users.find((x) => String(x._id) === String(u))?.name ?? null) : null);
  return {
    ...listItem(p, p.party ? parties.get(String(p.party)) : undefined),
    note: p.note,
    allocations: p.allocations.map((a) => {
      const doc = docById.get(String(a.docId));
      return {
        docType: a.docType,
        docId: String(a.docId),
        no: a.docType === 'OPENING' ? OPENING_LABEL[p.partyType] : (doc?.no ?? '?'),
        date: doc?.date ?? null,
        amount: fromPaisa(a.amount),
      };
    }),
    void: p.void ? { reason: p.void.reason, by: nameOf(p.void.by) ?? 'Unknown', at: p.void.at.toISOString() } : null,
    createdBy: nameOf(p.createdBy),
    createdAt: p.createdAt.toISOString(),
  };
}
