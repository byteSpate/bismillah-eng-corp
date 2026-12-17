/**
 * Supplier bills (prd.md FR-B2-02…04; schema.md §9 bills; trd.md §6.4 `/bills`; app-flow.md §5.2
 * step 2). One transaction saves the bill, adds to the PO issued's billed quantities (no more than
 * is left on each line) and posts a BILL credit to the supplier through LedgerService. A void
 * reverses it; it is refused once money is allocated.
 */
import mongoose, { type Types } from 'mongoose';
import { lineValue, paymentStatus } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import { MAX_BILL_ATTACHMENTS, type BillListItem, type BillListQuery, type BillView, type BillVoidInput, type CreateBillInput } from '@shared/schemas/bills';
import { fromMilli, fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import type { DocRef } from '../../lib/doc-ref';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { CustomerOrder } from '../customer-orders/customer-order.model';
import { StoredFile } from '../files/file.model';
import * as files from '../files/files.service';
import * as ledger from '../ledger/ledger.service';
import { Supplier } from '../suppliers/supplier.model';
import { User } from '../users/user.model';
import { VendorOrder } from '../vendor-orders/vendor-order.model';
import * as pos from '../vendor-orders/vendor-orders.service';
import { Bill, type BillDoc } from './bill.model';

const ENTITY = 'Bill';
const REF_TYPE = 'BILL';
const invalid = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);
const alreadyVoided = (): AppError => new AppError('BUSINESS_RULE', 'This bill is already voided.');

export async function create(input: CreateBillInput, actor: Actor): Promise<BillView> {
  const id = await withTx(async (session) => {
    const supplier = await Supplier.findById(input.supplierId, { isActive: 1 }).session(session).lean();
    if (!supplier) throw invalid('supplierId', 'This supplier was not found');
    if (!supplier.isActive) throw invalid('supplierId', 'This supplier is inactive');

    const po = input.vendorOrderId ? await pos.openForUse(input.vendorOrderId, session) : null;
    if (po && String(po.supplier) !== String(supplier._id)) throw invalid('supplierId', `${po.poNo} is for another supplier`);
    const poLines = new Map((po?.lines ?? []).map((l) => [String(l._id), l]));
    const billed = new Map<string, number>();
    const lines = input.lines.map((l, i) => {
      if (l.vendorOrderLineId) {
        const pl = poLines.get(l.vendorOrderLineId);
        if (!pl) throw invalid(`lines.${String(i)}.vendorOrderLineId`, 'This is not a line of the PO');
        const left = pl.qty - pl.billedQty;
        if (l.qty > left) throw invalid(`lines.${String(i)}.qty`, `Only ${fromMilli(Math.max(0, left))} ${pl.unitLabel} left to bill`);
        billed.set(String(pl._id), l.qty);
      }
      return {
        vendorOrderLineId: l.vendorOrderLineId ? new mongoose.Types.ObjectId(l.vendorOrderLineId) : null,
        description: l.description,
        qty: l.qty,
        rate: l.rate,
        amount: lineValue(l.qty, l.rate),
      };
    });

    let order: Types.ObjectId | null = po?.order ?? null;
    if (input.orderId) {
      const job = await CustomerOrder.findById(input.orderId, { status: 1 }).session(session).lean();
      if (!job) throw invalid('orderId', 'This job was not found');
      if (job.status !== 'ACTIVE') throw invalid('orderId', 'This job is voided');
      order = job._id;
    }

    const subtotal = lines.reduce((sum, l) => sum + l.amount, 0);
    const total = subtotal + input.vatAmount;
    const _id = new mongoose.Types.ObjectId();
    const billNo = await nextDocNumber('BILL', input.date.slice(0, 4), session);
    await Bill.create(
      [
        {
          _id,
          billNo,
          supplierBillNo: input.supplierBillNo,
          supplier: supplier._id,
          vendorOrder: po?._id ?? null,
          order,
          date: input.date,
          dueDate: input.dueDate ?? null,
          lines,
          subtotal,
          vatAmount: input.vatAmount,
          total,
          paidAmount: 0,
          paymentStatus: paymentStatus(total, 0),
          createdBy: actor.id,
        },
      ],
      { session },
    );
    if (po) await pos.moveLineQty(po, 'billedQty', billed, session);
    const ref: DocRef = { type: REF_TYPE, id: _id, no: billNo };
    if (total > 0) await ledger.post([{ partyType: 'SUPPLIER', party: supplier._id, kind: 'BILL', credit: total, date: input.date, ref }], session, actor.id);
    await audit.record({ actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: _id, after: { billNo, poNo: po?.poNo ?? null, total: fromPaisa(total) } }, session);
    return _id;
  });
  return get(String(id));
}

/** Takes the bill off the supplier's ledger and its quantities off the PO issued. */
export async function voidBill(id: string, input: BillVoidInput, actor: Actor): Promise<BillView> {
  await withTx(async (session) => {
    const bill = await Bill.findById(id, { billNo: 1, vendorOrder: 1, lines: 1, status: 1, paidAmount: 1, total: 1 }).session(session).lean();
    if (!bill) throw notFound('Bill');
    if (bill.status === 'VOIDED') throw alreadyVoided();
    if (bill.paidAmount > 0) throw new AppError('BUSINESS_RULE', 'Payments are allocated to this bill. Void them first.');
    const res = await Bill.updateOne(
      { _id: bill._id, status: 'ACTIVE', paidAmount: 0 },
      { $set: { status: 'VOIDED', void: { reason: input.reason, by: new mongoose.Types.ObjectId(actor.id), at: new Date() } } },
      { session },
    );
    if (res.modifiedCount !== 1) throw alreadyVoided();
    await ledger.reverse({ type: REF_TYPE, id: bill._id }, { date: todayBizDate(), note: input.reason }, session, actor.id);
    if (bill.vendorOrder) {
      const po = await VendorOrder.findById(bill.vendorOrder, { lines: 1 }).session(session).lean();
      if (!po) throw notFound('PO');
      const delta = new Map<string, number>();
      for (const l of bill.lines) if (l.vendorOrderLineId) delta.set(String(l.vendorOrderLineId), -l.qty);
      await pos.moveLineQty(po, 'billedQty', delta, session);
    }
    await audit.record(
      { actor: actor.id, action: 'VOID', entity: ENTITY, entityId: bill._id, reason: input.reason, before: { billNo: bill.billNo, total: fromPaisa(bill.total) } },
      session,
    );
  });
  return get(id);
}

/** FR-B2-02: the supplier's bill (pdf, jpg or png). At most MAX_BILL_ATTACHMENTS per bill. */
export async function addAttachment(id: string, upload: files.Upload, actor: Actor): Promise<BillView> {
  const bill = await Bill.findById(id, { attachments: 1 }).lean();
  if (!bill) throw notFound('Bill');
  const full = (): AppError => new AppError('BUSINESS_RULE', `A bill holds at most ${String(MAX_BILL_ATTACHMENTS)} files.`);
  if (bill.attachments.length >= MAX_BILL_ATTACHMENTS) throw full();
  await files.store(upload, { type: 'BILL', id: bill._id }, actor, (save) =>
    withTx(async (session) => {
      const file = await save(session);
      const res = await Bill.updateOne(
        { _id: bill._id, [`attachments.${String(MAX_BILL_ATTACHMENTS - 1)}`]: { $exists: false } },
        { $push: { attachments: file._id } },
        { session },
      );
      if (res.modifiedCount !== 1) throw full();
      await audit.record({ actor: actor.id, action: 'UPDATE', entity: ENTITY, entityId: bill._id, after: { attachment: file.originalName } }, session);
    }),
  );
  return get(id);
}

// ---------- reading ----------
type Row = BillDoc & { _id: Types.ObjectId };
type Refs = Awaited<ReturnType<typeof refsOf>>;

async function refsOf(rows: readonly Row[]) {
  const [suppliers, poRows, jobs, users] = await Promise.all([
    Supplier.find({ _id: { $in: rows.map((r) => r.supplier) } }, { code: 1, name: 1 }).lean(),
    VendorOrder.find({ _id: { $in: rows.flatMap((r) => (r.vendorOrder ? [r.vendorOrder] : [])) } }, { poNo: 1 }).lean(),
    CustomerOrder.find({ _id: { $in: rows.flatMap((r) => (r.order ? [r.order] : [])) } }, { orderNo: 1, title: 1 }).lean(),
    User.find({ _id: { $in: rows.flatMap((r) => [r.createdBy, r.void?.by]).filter((u) => u) } }, { name: 1 }).lean(),
  ]);
  return {
    suppliers: new Map(suppliers.map((s) => [String(s._id), { id: String(s._id), code: s.code, name: s.name }])),
    pos: new Map(poRows.map((p) => [String(p._id), { id: String(p._id), poNo: p.poNo }])),
    jobs: new Map(jobs.map((o) => [String(o._id), { id: String(o._id), orderNo: o.orderNo, title: o.title }])),
    names: new Map(users.map((u) => [String(u._id), u.name])),
  };
}

function listItem(r: Row, refs: Refs): BillListItem {
  return {
    id: String(r._id),
    billNo: r.billNo,
    supplierBillNo: r.supplierBillNo,
    date: r.date,
    dueDate: r.dueDate,
    supplier: refs.suppliers.get(String(r.supplier)) ?? { id: String(r.supplier), code: '?', name: 'Unknown supplier' },
    vendorOrder: r.vendorOrder ? (refs.pos.get(String(r.vendorOrder)) ?? { id: String(r.vendorOrder), poNo: '?' }) : null,
    order: r.order ? (refs.jobs.get(String(r.order)) ?? { id: String(r.order), orderNo: '?', title: '' }) : null,
    total: fromPaisa(r.total),
    paidAmount: fromPaisa(r.paidAmount),
    due: fromPaisa(r.status === 'VOIDED' ? 0 : r.total - r.paidAmount),
    paymentStatus: r.paymentStatus,
    status: r.status,
    createdBy: r.createdBy ? (refs.names.get(String(r.createdBy)) ?? null) : null,
  };
}

/** Newest first. `q` matches the start of our bill number or of the supplier's. */
export async function list(q: BillListQuery): Promise<{ rows: BillListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.supplierId) filter.supplier = new mongoose.Types.ObjectId(q.supplierId);
  if (q.vendorOrderId) filter.vendorOrder = new mongoose.Types.ObjectId(q.vendorOrderId);
  if (q.orderId) filter.order = new mongoose.Types.ObjectId(q.orderId);
  if (q.paymentStatus) filter.paymentStatus = q.paymentStatus;
  if (q.status) filter.status = q.status;
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.q) {
    const start = escapeRegex(q.q);
    filter.$or = [{ billNo: new RegExp(`^${start.toUpperCase()}`) }, { supplierBillNo: new RegExp(`^${start}`, 'i') }];
  }
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([Bill.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(), Bill.countDocuments(filter)]);
  const refs = await refsOf(rows);
  return { rows: rows.map((r) => listItem(r, refs)), total };
}

export async function get(id: string): Promise<BillView> {
  const r = await Bill.findById(id).lean();
  if (!r) throw notFound('Bill');
  const [refs, attachments] = await Promise.all([refsOf([r]), StoredFile.find({ _id: { $in: r.attachments } }, { originalName: 1, mimeType: 1, size: 1 }).lean()]);
  const fileById = new Map(attachments.map((f) => [String(f._id), f]));
  return {
    ...listItem(r, refs),
    lines: r.lines.map((l) => ({
      id: String(l._id),
      vendorOrderLineId: l.vendorOrderLineId ? String(l.vendorOrderLineId) : null,
      description: l.description,
      qty: fromMilli(l.qty),
      rate: fromPaisa(l.rate),
      amount: fromPaisa(l.amount),
    })),
    subtotal: fromPaisa(r.subtotal),
    vatAmount: fromPaisa(r.vatAmount),
    attachments: r.attachments.flatMap((fid) => {
      const f = fileById.get(String(fid));
      return f ? [files.infoOf(f)] : [];
    }),
    void: r.void ? { reason: r.void.reason, by: refs.names.get(String(r.void.by)) ?? 'Unknown', at: r.void.at.toISOString() } : null,
    createdAt: r.createdAt.toISOString(),
  };
}
