/**
 * Cash refunds (prd.md FR-A5-04, schema.md §5 refunds, trd.md §6.4 `/refunds`, app-flow.md §4.6).
 *
 * A request holds that much of the customer's credit while it waits (payments.service creditOf),
 * so the same money can't also be spent on a sale. Admin approves: a payment voucher (PV) hands
 * the money over and a REFUND ledger debit takes it off what we owe the customer. Admin rejects
 * with a note: the hold is released and the amount stays as the customer's credit.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { todayBizDate } from '@shared/dates';
import type { ApproveRefundInput, CreateRefundInput, RefundListItem, RefundListQuery, RefundView, RejectRefundInput } from '@shared/schemas/refunds';
import { fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Customer } from '../customers/customer.model';
import { Exchange } from '../exchanges/exchange.model';
import * as ledger from '../ledger/ledger.service';
import { Notification } from '../notifications/notification.model';
import { Payment } from '../payments/payment.model';
import { creditOf } from '../payments/payments.service';
import { User } from '../users/user.model';
import { Refund, type RefundDoc } from './refund.model';

const ENTITY = 'Refund';
const linkOf = (id: Types.ObjectId): string => `/sales/refunds/${String(id)}`;
const fieldError = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);

// ---------- requesting ----------
/**
 * Saves a REQUESTED refund and tells every active Admin. `about` names what it is for in the
 * notification ("EXC-2026-000012" or the customer). Runs inside the caller's transaction.
 */
export async function openRequest(
  args: { customer: Types.ObjectId; exchange: Types.ObjectId | null; amount: number; reason: string; about: string; actor: string },
  session: ClientSession,
): Promise<{ id: Types.ObjectId; refundNo: string }> {
  const _id = new mongoose.Types.ObjectId();
  const refundNo = await nextDocNumber('RFD', todayBizDate().slice(0, 4), session);
  await Refund.create(
    [{ _id, refundNo, customer: args.customer, exchange: args.exchange, amount: args.amount, reason: args.reason, requestedBy: args.actor }],
    { session },
  );
  const admins = await User.find({ role: 'ADMIN', isActive: true }, { _id: 1 }).session(session).lean();
  await Notification.insertMany(
    admins.map((a) => ({
      user: a._id,
      kind: 'REFUND_REQUESTED',
      title: `Refund requested: ৳ ${fromPaisa(args.amount)}, ${args.about}`,
      body: args.reason,
      link: linkOf(_id),
    })),
    { session },
  );
  await audit.record(
    {
      actor: args.actor,
      action: 'CREATE',
      entity: ENTITY,
      entityId: _id,
      after: { refundNo, customer: String(args.customer), amount: args.amount, exchange: args.exchange ? String(args.exchange) : null },
    },
    session,
  );
  return { id: _id, refundNo };
}

/** POST /refunds: pay out credit the customer already holds (up to that credit). */
export async function request(input: CreateRefundInput, actor: Actor): Promise<RefundView> {
  const id = await withTx(async (session) => {
    const customer = await Customer.findById(input.customerId, { code: 1, name: 1 }).session(session).lean();
    if (!customer) throw fieldError('customerId', 'Pick a customer');
    // Every credit change writes the customer, so two requests for the same credit can't both commit.
    await Customer.updateOne({ _id: customer._id }, { $currentDate: { updatedAt: true } }, { session });
    const { id: refundId } = await openRequest(
      { customer: customer._id, exchange: null, amount: input.amount, reason: input.reason, about: `${customer.name} (${customer.code})`, actor: actor.id },
      session,
    );
    const left = await creditOf(customer._id, session);
    if (left < 0) {
      throw new AppError('OVER_PAYMENT', 'That is more than the customer’s credit.', [
        { path: 'amount', message: `Only ${fromPaisa(Math.max(0, left + input.amount))} of credit to refund` },
      ]);
    }
    return refundId;
  });
  return get(String(id));
}

// ---------- Admin decisions ----------
async function tellRequester(r: RefundDoc & { _id: Types.ObjectId }, title: string, body: string | null, session: ClientSession): Promise<void> {
  await Notification.create([{ user: r.requestedBy, kind: 'REFUND_DECIDED', title, body, link: linkOf(r._id) }], { session });
}

/** Approve: the money leaves (voucher PV-…, REFUND ledger debit). Admin (refunds.decide). */
export async function approve(id: string, input: ApproveRefundInput, actor: Actor): Promise<RefundView> {
  const date = input.date ?? todayBizDate();
  if (date > todayBizDate()) throw fieldError('date', 'The refund can’t be dated in the future');
  await withTx(async (session) => {
    const r = await Refund.findById(id).session(session).lean();
    if (!r) throw notFound('Refund');
    const paymentId = new mongoose.Types.ObjectId();
    const res = await Refund.updateOne(
      { _id: r._id, status: 'REQUESTED' },
      { $set: { status: 'APPROVED', decidedBy: new mongoose.Types.ObjectId(actor.id), decidedAt: new Date(), payment: paymentId } },
      { session },
    );
    if (res.modifiedCount !== 1) throw new AppError('ALREADY_DECIDED', 'This refund has already been decided.');
    const paymentNo = await nextDocNumber('PV', date.slice(0, 4), session);
    await Payment.create(
      [
        {
          _id: paymentId,
          paymentNo,
          direction: 'OUT',
          partyType: 'CUSTOMER',
          party: r.customer,
          date,
          method: input.method,
          amount: r.amount,
          reference: input.reference,
          note: `Refund ${r.refundNo}`,
          allocations: [{ docType: 'REFUND', docId: r._id, amount: r.amount }],
          createdBy: actor.id,
        },
      ],
      { session },
    );
    await ledger.post(
      [{ partyType: 'CUSTOMER', party: r.customer, kind: 'REFUND', debit: r.amount, date, ref: { type: 'REFUND', id: r._id, no: r.refundNo }, note: paymentNo }],
      session,
      actor.id,
    );
    await tellRequester(r, `Refund approved: ৳ ${fromPaisa(r.amount)}, ${r.refundNo}`, `Paid out on ${paymentNo}`, session);
    await audit.record(
      {
        actor: actor.id,
        action: 'UPDATE',
        entity: ENTITY,
        entityId: r._id,
        before: { status: 'REQUESTED' },
        after: { status: 'APPROVED', paymentNo, method: input.method },
      },
      session,
    );
  });
  return get(id);
}

/** Reject with a note: the amount stays as the customer's credit. Admin (refunds.decide). */
export async function reject(id: string, input: RejectRefundInput, actor: Actor): Promise<RefundView> {
  await withTx(async (session) => {
    const r = await Refund.findById(id).session(session).lean();
    if (!r) throw notFound('Refund');
    const res = await Refund.updateOne(
      { _id: r._id, status: 'REQUESTED' },
      { $set: { status: 'REJECTED', decidedBy: new mongoose.Types.ObjectId(actor.id), decidedAt: new Date(), decisionNote: input.note } },
      { session },
    );
    if (res.modifiedCount !== 1) throw new AppError('ALREADY_DECIDED', 'This refund has already been decided.');
    await tellRequester(r, `Refund rejected: ৳ ${fromPaisa(r.amount)}, ${r.refundNo}`, `${input.note} The amount stays as the customer’s credit.`, session);
    await audit.record(
      { actor: actor.id, action: 'UPDATE', entity: ENTITY, entityId: r._id, reason: input.note, before: { status: 'REQUESTED' }, after: { status: 'REJECTED' } },
      session,
    );
  });
  return get(id);
}

// ---------- reading ----------
type RefundRow = RefundDoc & { _id: Types.ObjectId };

async function views(rows: readonly RefundRow[]): Promise<RefundView[]> {
  const [customers, exchanges, payments, users] = await Promise.all([
    Customer.find({ _id: { $in: rows.map((r) => r.customer) } }, { code: 1, name: 1, phone: 1 }).lean(),
    Exchange.find({ _id: { $in: rows.flatMap((r) => (r.exchange ? [r.exchange] : [])) } }, { exchangeNo: 1 }).lean(),
    Payment.find({ _id: { $in: rows.flatMap((r) => (r.payment ? [r.payment] : [])) } }, { paymentNo: 1, date: 1, method: 1, reference: 1 }).lean(),
    User.find({ _id: { $in: rows.flatMap((r) => [r.requestedBy, r.decidedBy].filter((u) => u)) } }, { name: 1 }).lean(),
  ]);
  const customerOf = new Map(customers.map((x) => [String(x._id), x]));
  const exchangeOf = new Map(exchanges.map((x) => [String(x._id), x]));
  const paymentOf = new Map(payments.map((x) => [String(x._id), x]));
  const nameOf = (u: Types.ObjectId | null): string | null => (u ? (users.find((x) => String(x._id) === String(u))?.name ?? null) : null);
  return rows.map((r) => {
    const c = customerOf.get(String(r.customer));
    const p = r.payment ? paymentOf.get(String(r.payment)) : undefined;
    return {
      id: String(r._id),
      refundNo: r.refundNo,
      customer: c
        ? { id: String(c._id), code: c.code, name: c.name, phone: c.phone ?? null }
        : { id: String(r.customer), code: '?', name: 'Unknown customer', phone: null },
      exchange: r.exchange ? { id: String(r.exchange), exchangeNo: exchangeOf.get(String(r.exchange))?.exchangeNo ?? '?' } : null,
      amount: fromPaisa(r.amount),
      reason: r.reason,
      status: r.status,
      requestedBy: nameOf(r.requestedBy),
      createdAt: r.createdAt.toISOString(),
      decidedBy: nameOf(r.decidedBy),
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      decisionNote: r.decisionNote,
      payment: p ? { id: String(p._id), paymentNo: p.paymentNo, date: p.date, method: p.method, reference: p.reference } : null,
    };
  });
}

/** Newest first. `q` matches the start of the refund number; `status` finds the waiting ones. */
export async function list(q: RefundListQuery): Promise<{ rows: RefundListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.status) filter.status = q.status;
  if (q.customerId) filter.customer = new mongoose.Types.ObjectId(q.customerId);
  if (q.q) filter.refundNo = new RegExp(`^${escapeRegex(q.q.trim().toUpperCase())}`);
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([Refund.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(), Refund.countDocuments(filter)]);
  return { rows: await views(rows), total };
}

export async function get(id: string): Promise<RefundView> {
  const r = await Refund.findById(id).lean();
  if (!r) throw notFound('Refund');
  const [view] = await views([r]);
  if (!view) throw notFound('Refund');
  return view;
}
