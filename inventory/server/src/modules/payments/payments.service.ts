/**
 * Supplier payments (prd.md FR-A3-04/05, schema.md §6, trd.md §6.4 `/payments`, app-flow.md §4.2a).
 * A payment out is a voucher `PV-…`. Money handed over posts a PAYMENT_OUT ledger debit; what it
 * isn't allocated to (purchases, the opening payable) is a supplier advance. Using an advance is a
 * CREDIT_BALANCE payment: fully allocated, no ledger entry, because the balance already counts it
 * (owner's choice 2026-12-12). Voiding reverses all of it. Payments in arrive with sales (M2).
 *
 * advance = Σ money paid (active, not CREDIT_BALANCE) − Σ allocated to the opening payable
 *           − Σ paidAmount of active purchases.
 * Payments allocated to a voided purchase stay, so they become advance (owner's choice 2026-12-10).
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { paymentStatus } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type { CreatePaymentInput, PaymentListItem, PaymentListQuery, PaymentView, SupplierDues } from '@shared/schemas/payments';
import type { VoidInput } from '@shared/schemas/purchases';
import { fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import * as ledger from '../ledger/ledger.service';
import { isLocked } from '../opening/opening.service';
import { Purchase } from '../purchases/purchase.model';
import { Supplier } from '../suppliers/supplier.model';
import { User } from '../users/user.model';
import { Payment, type PaymentDoc } from './payment.model';

const ENTITY = 'Payment';
const OPENING_LABEL = 'Opening payable';
const yearOf = (bizDate: string): string => bizDate.slice(0, 4);
const oid = (id: string | Types.ObjectId): Types.ObjectId => new mongoose.Types.ObjectId(String(id));
const fieldError = (path: string, message: string): AppError =>
  new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);

// ---------- what is owed and what is paid ahead ----------
async function sum(pipeline: mongoose.PipelineStage[], model: 'payments' | 'purchases', session?: ClientSession): Promise<number> {
  const run = model === 'payments' ? Payment.aggregate<{ n: number }>(pipeline) : Purchase.aggregate<{ n: number }>(pipeline);
  const [row] = await run.session(session ?? null);
  return row?.n ?? 0;
}
const supplierPayments = (supplier: Types.ObjectId) => ({ status: 'ACTIVE', direction: 'OUT', partyType: 'SUPPLIER', party: supplier });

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

// ---------- create ----------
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

// ---------- void ----------
/**
 * Voids a payment: purchases it paid become due again and its ledger debit is reversed. Blocked
 * when an advance payment has already used the money it left over.
 */
export async function voidPayment(paymentId: string, input: VoidInput, actor: Actor): Promise<PaymentView> {
  await withTx(async (session) => {
    const pay = await Payment.findById(paymentId).session(session).lean();
    if (!pay || pay.direction !== 'OUT' || !pay.party) throw notFound('Payment');
    if (pay.status === 'VOIDED') throw new AppError('BUSINESS_RULE', 'This payment is already voided.');
    await Supplier.updateOne({ _id: pay.party }, { $currentDate: { updatedAt: true } }, { session });

    const res = await Payment.updateOne(
      { _id: pay._id, status: 'ACTIVE' },
      { $set: { status: 'VOIDED', void: { reason: input.reason, by: oid(actor.id), at: new Date() } } },
      { session },
    );
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', 'This payment is already voided.');
    for (const a of pay.allocations) {
      if (a.docType !== 'PURCHASE') continue;
      const p = await Purchase.findById(a.docId, { total: 1, paidAmount: 1 }).session(session).lean();
      if (!p) continue;
      const paid = Math.max(0, p.paidAmount - a.amount);
      await Purchase.updateOne({ _id: p._id }, { $set: { paidAmount: paid, paymentStatus: paymentStatus(p.total, paid) } }, { session });
    }
    if (pay.method !== 'CREDIT_BALANCE') {
      await ledger.reverse({ type: 'PAYMENT', id: pay._id }, { date: todayBizDate(), note: input.reason }, session, actor.id);
    }
    if ((await advanceOf(pay.party, session)) < 0) {
      throw new AppError('BUSINESS_RULE', 'The advance from this payment has already been used. Void the advance payment that used it first.');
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
    party: p.party ? (party ? { id: String(party._id), code: party.code, name: party.name } : { id: String(p.party), code: '?', name: 'Unknown supplier' }) : null,
    method: p.method,
    amount: fromPaisa(p.amount),
    allocated: fromPaisa(allocated),
    unallocated: fromPaisa(p.amount - allocated),
    reference: p.reference,
    status: p.status,
  };
}

/** Payments out, newest first. `q` matches the start of the voucher number or the reference. */
export async function list(q: PaymentListQuery): Promise<{ rows: PaymentListItem[]; total: number }> {
  const filter: Record<string, unknown> = { direction: 'OUT', partyType: 'SUPPLIER' };
  if (q.supplierId) filter.party = oid(q.supplierId);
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
  const suppliers = await Supplier.find({ _id: { $in: rows.flatMap((r) => (r.party ? [r.party] : [])) } }, { code: 1, name: 1 }).lean();
  const byId = new Map(suppliers.map((s) => [String(s._id), s]));
  return { rows: rows.map((r) => listItem(r, r.party ? byId.get(String(r.party)) : undefined)), total };
}

export async function get(id: string): Promise<PaymentView> {
  const p = await Payment.findById(id).lean();
  if (!p || p.direction !== 'OUT') throw notFound('Payment');
  const purchaseIds = p.allocations.filter((a) => a.docType === 'PURCHASE').map((a) => a.docId);
  const [supplier, purchases, users] = await Promise.all([
    p.party ? Supplier.findById(p.party, { code: 1, name: 1 }).lean() : null,
    Purchase.find({ _id: { $in: purchaseIds } }, { purchaseNo: 1, date: 1 }).lean(),
    User.find({ _id: { $in: [p.createdBy, p.void?.by].filter((u) => u) } }, { name: 1 }).lean(),
  ]);
  const purchaseById = new Map(purchases.map((x) => [String(x._id), x]));
  const nameOf = (u: Types.ObjectId | null | undefined): string | null => (u ? (users.find((x) => String(x._id) === String(u))?.name ?? null) : null);
  return {
    ...listItem(p, supplier ?? undefined),
    note: p.note,
    allocations: p.allocations.map((a) => {
      const doc = a.docType === 'PURCHASE' ? purchaseById.get(String(a.docId)) : undefined;
      return {
        docType: a.docType,
        docId: String(a.docId),
        no: a.docType === 'OPENING' ? OPENING_LABEL : (doc?.purchaseNo ?? '?'),
        date: doc?.date ?? null,
        amount: fromPaisa(a.amount),
      };
    }),
    void: p.void ? { reason: p.void.reason, by: nameOf(p.void.by) ?? 'Unknown', at: p.void.at.toISOString() } : null,
    createdBy: nameOf(p.createdBy),
    createdAt: p.createdAt.toISOString(),
  };
}
