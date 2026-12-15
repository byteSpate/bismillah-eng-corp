import mongoose, { type ClientSession, type Types } from 'mongoose';
import { costValue, documentTotals, paymentStatus } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type { PaymentMethod, PriceTier } from '@shared/enums';
import type { CreateSaleInput, PosConfig, SaleListItem, SaleListQuery, SaleView, SaleVoidInput, TodaySummary } from '@shared/schemas/sales';
import { COST_PER_PAISA, fromMilli, fromPaisa, fromRate } from '@shared/units';
import { withTx } from '../../lib/db';
import type { DocRef } from '../../lib/doc-ref';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Customer } from '../customers/customer.model';
import { Exchange } from '../exchanges/exchange.model';
import * as ledger from '../ledger/ledger.service';
import { Payment } from '../payments/payment.model';
import { Product } from '../products/product.model';
import { isWhole, wholeQtyError } from '../products/products.service';
import * as settings from '../settings/settings.service';
import * as stock from '../stock/stock.service';
import { Unit } from '../units/unit.model';
import { User } from '../users/user.model';
import { Sale, type SaleDoc, type SaleItem } from './sale.model';

const ENTITY = 'Sale';
const yearOf = (bizDate: string): string => bizDate.slice(0, 4);
const fieldError = (path: string, message: string): AppError =>
  new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);
const WALK_IN_DUE = 'Walk-in sales must be paid in full. Select or add a customer.';

/** Showroom staff see no cost and only today's sales (app-flow.md §2–3). */
export const isStaff = (actor: Pick<Actor, 'role'>): boolean => actor.role === 'SHOWROOM_STAFF';

export interface ProductInfo {
  _id: Types.ObjectId;
  code: string;
  name: string;
  isActive: boolean;
  shopPrice: number;
  wholesalePrice: number;
  avgCost: number;
  unit: { shortName: string; allowDecimals: boolean };
}
export async function productsById(ids: readonly (string | Types.ObjectId)[], session?: ClientSession): Promise<Map<string, ProductInfo>> {
  const products = await Product.find({ _id: { $in: ids } }, { code: 1, name: 1, unit: 1, isActive: 1, shopPrice: 1, wholesalePrice: 1, avgCost: 1 })
    .session(session ?? null)
    .lean();
  const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1, allowDecimals: 1 }).session(session ?? null).lean();
  const unitById = new Map(units.map((u) => [String(u._id), { shortName: u.shortName, allowDecimals: u.allowDecimals }]));
  return new Map(
    products.flatMap((p) => {
      const unit = unitById.get(String(p.unit));
      return unit ? [[String(p._id), { ...p, unit }] as const] : [];
    }),
  );
}

export const tierPrice = (p: ProductInfo, tier: PriceTier): number => (tier === 'WHOLESALE' ? p.wholesalePrice : p.shopPrice);

// ---------- create ----------
/**
 * FR-A4-01…05: one transaction saves the sale, takes the stock out (conditional, so two counters can't
 * both sell the last unit), posts the customer's ledger and writes a money receipt per payment.
 */
export async function create(input: CreateSaleInput, actor: Actor): Promise<SaleView> {
  const id = await withTx(async (session) => {
    const customer = input.customerId
      ? await Customer.findById(input.customerId, { code: 1, name: 1, type: 1, isActive: 1, creditLimit: 1, balance: 1 }).session(session).lean()
      : null;
    if (input.customerId && !customer) throw notFound('Customer');
    if (customer && !customer.isActive) throw fieldError('customerId', 'This customer is inactive. Make them active first.');
    const priceTier: PriceTier = customer?.type === 'DISTRIBUTOR' ? 'WHOLESALE' : 'SHOP';

    const vat = await settings.get('vat');
    if (!vat.allowedRates.includes(input.vatRate)) throw fieldError('vatRate', 'Pick one of the VAT rates in settings');

    const products = await productsById(
      input.items.map((i) => i.productId),
      session,
    );
    const lines = input.items.map((item, i) => {
      const p = products.get(item.productId);
      if (!p) throw notFound('Product');
      const at = `items.${String(i)}`;
      if (!p.isActive) throw fieldError(`${at}.productId`, `${p.code} is inactive`);
      if (!p.unit.allowDecimals && !isWhole(item.qty)) throw wholeQtyError(`${at}.qty`, p.unit);
      const listPrice = tierPrice(p, priceTier);
      const priceOverridden = item.unitPrice !== listPrice;
      if (priceOverridden && isStaff(actor) && item.unitPrice * COST_PER_PAISA < p.avgCost) {
        throw fieldError(`${at}.unitPrice`, 'That is below cost. Ask a Manager to change the price.');
      }
      return { ...item, product: p, listPrice, priceOverridden };
    });

    const totals = documentTotals({ lines: input.items, discount: input.discount, vatRate: input.vatRate, extraCharges: input.extraCharges });
    const paid = input.payments.reduce((sum, p) => sum + p.amount, 0);
    if (paid > totals.total) throw new AppError('OVER_PAYMENT', 'The payments are more than the total. Give the rest back as change.');
    const due = totals.total - paid;
    if (!customer && due > 0) throw new AppError('BUSINESS_RULE', WALK_IN_DUE);
    if (customer && due > 0 && customer.creditLimit !== null && customer.balance + due > customer.creditLimit) {
      const message = `This sale takes ${customer.name} past their credit limit of ৳ ${fromPaisa(customer.creditLimit)} (they would owe ৳ ${fromPaisa(customer.balance + due)}).`;
      if (isStaff(actor)) throw new AppError('BUSINESS_RULE', `${message} Ask a Manager.`);
      if (!input.confirmOverLimit) throw new AppError('BUSINESS_RULE', message, [{ path: 'confirmOverLimit', message: 'Confirm to go past the credit limit' }]);
    }

    const _id = new mongoose.Types.ObjectId();
    const saleNo = await nextDocNumber('SAL', yearOf(input.date), session);
    const ref: DocRef = { type: 'SALE', id: _id, no: saleNo };
    const items: SaleItem[] = lines.map((l, i) => ({
      _id: new mongoose.Types.ObjectId(),
      product: l.product._id,
      qty: l.qty,
      listPrice: l.listPrice,
      unitPrice: l.unitPrice,
      priceOverridden: l.priceOverridden,
      discount: l.discount,
      lineTotal: totals.lineAmounts[i] ?? 0,
      unitCost: 0,
      returnedQty: 0,
    }));

    let movements: Awaited<ReturnType<typeof stock.stockOut>>;
    try {
      movements = await stock.stockOut(
        items.map((i) => ({ product: i.product, qty: i.qty })),
        { type: 'SALE_OUT', ref, date: input.date, actor: actor.id },
        session,
      );
    } catch (err) {
      if (err instanceof AppError && err.code === 'INSUFFICIENT_STOCK') {
        // Point the error at the cart line (trd.md §6.4: details[].path = items.i.qty).
        const details = (err.details ?? []).map((d) => {
          const index = items.findIndex((i) => String(i.product) === d.productId);
          return { ...d, path: index >= 0 ? `items.${String(index)}.qty` : d.path };
        });
        throw new AppError('INSUFFICIENT_STOCK', err.message, details);
      }
      throw err;
    }
    const costOf = new Map(movements.map((m) => [String(m.product), m.unitCost]));
    for (const i of items) i.unitCost = costOf.get(String(i.product)) ?? 0;
    const costTotal = items.reduce((sum, i) => sum + costValue(i.qty, i.unitCost), 0);

    await Sale.create(
      [
        {
          _id,
          saleNo,
          date: input.date,
          customer: customer?._id ?? null,
          walkIn: customer ? { name: null, phone: null } : input.walkIn,
          priceTier,
          items,
          subtotal: totals.subtotal,
          discount: input.discount,
          vatRate: input.vatRate,
          vatAmount: totals.vat,
          extraCharges: input.extraCharges,
          total: totals.total,
          costTotal,
          paidAmount: paid,
          paymentStatus: paymentStatus(totals.total, paid),
          note: input.note ?? null,
          createdBy: actor.id,
        },
      ],
      { session },
    );

    if (customer && totals.total > 0) {
      await ledger.post([{ partyType: 'CUSTOMER', party: customer._id, kind: 'SALE', debit: totals.total, date: input.date, ref }], session, actor.id);
    }
    for (const p of input.payments) {
      const paymentId = new mongoose.Types.ObjectId();
      const paymentNo = await nextDocNumber('MR', yearOf(input.date), session);
      await Payment.create(
        [
          {
            _id: paymentId,
            paymentNo,
            direction: 'IN',
            partyType: 'CUSTOMER',
            party: customer?._id ?? null,
            date: input.date,
            method: p.method,
            amount: p.amount,
            reference: p.reference ?? null,
            note: `Paid with ${saleNo}`,
            allocations: [{ docType: 'SALE', docId: _id, amount: p.amount }],
            createdBy: actor.id,
          },
        ],
        { session },
      );
      if (customer) {
        await ledger.post(
          [{ partyType: 'CUSTOMER', party: customer._id, kind: 'PAYMENT_IN', credit: p.amount, date: input.date, ref: { type: 'PAYMENT', id: paymentId, no: paymentNo } }],
          session,
          actor.id,
        );
      }
    }
    await audit.record(
      {
        actor: actor.id,
        action: 'CREATE',
        entity: ENTITY,
        entityId: _id,
        after: { saleNo, customer: customer?.code ?? 'walk-in', total: totals.total, paid, overridden: items.filter((i) => i.priceOverridden).length },
      },
      session,
    );
    return _id;
  });
  return get(String(id), actor);
}

// ---------- void ----------
/**
 * Admin only (records.void). Stock goes back at the cost it left with, the sale comes off the
 * customer's ledger, and its money receipts are voided too: the money is handed back (owner's choice 2026-12-13).
 */
export async function voidSale(saleId: string, input: SaleVoidInput, actor: Actor): Promise<SaleView> {
  await withTx(async (session) => {
    const sale = await Sale.findById(saleId).session(session).lean();
    if (!sale) throw notFound('Sale');
    if (sale.status === 'VOIDED') throw new AppError('BUSINESS_RULE', 'This sale is already voided.');
    const exchange = await Exchange.findOne({ sale: sale._id, status: 'ACTIVE' }, { exchangeNo: 1 }).session(session).lean();
    if (exchange) throw new AppError('BUSINESS_RULE', `${exchange.exchangeNo} was made against this sale. Void that exchange first.`);
    const date = todayBizDate();
    const payments = await Payment.find({ 'allocations.docType': 'SALE', 'allocations.docId': sale._id, status: 'ACTIVE' }).session(session).lean();
    const shared = payments.find((p) => p.allocations.some((a) => !(a.docType === 'SALE' && String(a.docId) === String(sale._id))));
    if (shared) throw new AppError('BUSINESS_RULE', `Receipt ${shared.paymentNo} also pays other documents. Void that receipt first.`);
    const withCredit = payments.find((p) => p.allocations.reduce((sum, a) => sum + a.amount, 0) < p.amount);
    if (withCredit) throw new AppError('BUSINESS_RULE', `Receipt ${withCredit.paymentNo} also holds the customer's credit. Void that receipt first.`);

    await stock.reverse({ type: 'SALE', id: sale._id }, { date, note: input.reason, actor: actor.id }, session);
    await ledger.reverse({ type: 'SALE', id: sale._id }, { date, note: input.reason }, session, actor.id);
    const voidInfo = { reason: input.reason, by: new mongoose.Types.ObjectId(actor.id), at: new Date() };
    for (const p of payments) {
      await ledger.reverse({ type: 'PAYMENT', id: p._id }, { date, note: input.reason }, session, actor.id);
      await Payment.updateOne({ _id: p._id, status: 'ACTIVE' }, { $set: { status: 'VOIDED', void: voidInfo } }, { session });
    }
    const res = await Sale.updateOne({ _id: sale._id, status: 'ACTIVE' }, { $set: { status: 'VOIDED', void: voidInfo } }, { session });
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', 'This sale is already voided.');
    await audit.record(
      {
        actor: actor.id,
        action: 'VOID',
        entity: ENTITY,
        entityId: sale._id,
        reason: input.reason,
        before: { saleNo: sale.saleNo, total: sale.total, paid: sale.paidAmount, receipts: payments.map((p) => p.paymentNo) },
      },
      session,
    );
  });
  return get(saleId, actor);
}

// ---------- reading ----------
type CustomerHead = { _id: Types.ObjectId; code: string; name: string; phone?: string | null };
const customerRef = (c: CustomerHead | undefined, id: Types.ObjectId) =>
  c ? { id: String(c._id), code: c.code, name: c.name, phone: c.phone ?? null } : { id: String(id), code: '?', name: 'Unknown customer', phone: null };

function listItem(s: Omit<SaleDoc, 'items'> & { _id: Types.ObjectId }, customer: CustomerHead | undefined, createdBy: string | null): SaleListItem {
  return {
    id: String(s._id),
    saleNo: s.saleNo,
    date: s.date,
    customer: s.customer ? customerRef(customer, s.customer) : null,
    walkIn: { name: s.walkIn.name, phone: s.walkIn.phone },
    total: fromPaisa(s.total),
    paidAmount: fromPaisa(s.paidAmount),
    due: fromPaisa(Math.max(0, s.total - s.paidAmount)),
    paymentStatus: s.paymentStatus,
    status: s.status,
    createdBy,
  };
}

async function userNames(ids: readonly (Types.ObjectId | null | undefined)[]): Promise<(id: Types.ObjectId | null | undefined) => string | null> {
  const present = ids.filter((u): u is Types.ObjectId => Boolean(u));
  const users = await User.find({ _id: { $in: present } }, { name: 1 }).lean();
  const byId = new Map(users.map((u) => [String(u._id), u.name]));
  return (id) => (id ? (byId.get(String(id)) ?? null) : null);
}

/**
 * Newest first. `q` matches the start of the sale number, or a walk-in's or customer's phone.
 * Showroom staff see only today's sales (their "Today's sales" page).
 */
export async function list(q: SaleListQuery, actor: Actor): Promise<{ rows: SaleListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.customerId) filter.customer = new mongoose.Types.ObjectId(q.customerId);
  if (q.paymentStatus) filter.paymentStatus = q.paymentStatus;
  if (q.status) filter.status = q.status;
  if (isStaff(actor)) filter.date = todayBizDate();
  else if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.q) {
    const text = escapeRegex(q.q.trim());
    const byPhone = await Customer.find({ phone: new RegExp(`^${text}`) }, { _id: 1 }).limit(50).lean();
    filter.$or = [
      { saleNo: new RegExp(`^${text.toUpperCase()}`) },
      { 'walkIn.phone': new RegExp(`^${text}`) },
      ...(byPhone.length ? [{ customer: { $in: byPhone.map((c) => c._id) } }] : []),
    ];
  }
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    Sale.find(filter, { items: 0 }).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Sale.countDocuments(filter),
  ]);
  const [customers, nameOf] = await Promise.all([
    Customer.find({ _id: { $in: rows.flatMap((r) => (r.customer ? [r.customer] : [])) } }, { code: 1, name: 1, phone: 1 }).lean(),
    userNames(rows.map((r) => r.createdBy)),
  ]);
  const byId = new Map(customers.map((c) => [String(c._id), c]));
  return { rows: rows.map((r) => listItem(r, r.customer ? byId.get(String(r.customer)) : undefined, nameOf(r.createdBy))), total };
}

export async function get(id: string, actor: Actor): Promise<SaleView> {
  const s = await Sale.findById(id).lean();
  if (!s) throw notFound('Sale');
  if (isStaff(actor) && s.date !== todayBizDate()) throw notFound('Sale');
  const [customer, products, payments, nameOf] = await Promise.all([
    s.customer ? Customer.findById(s.customer, { code: 1, name: 1, phone: 1 }).lean() : null,
    productsById(s.items.map((i) => i.product)),
    Payment.find({ 'allocations.docType': 'SALE', 'allocations.docId': s._id }).sort({ date: 1, createdAt: 1 }).lean(),
    userNames([s.createdBy, s.void?.by]),
  ]);
  return {
    ...listItem(s, customer ?? undefined, nameOf(s.createdBy)),
    priceTier: s.priceTier,
    items: s.items.map((i) => {
      const p = products.get(String(i.product));
      return {
        id: String(i._id),
        product: p ? { id: String(p._id), code: p.code, name: p.name, unit: p.unit } : { id: String(i.product), code: '?', name: 'Unknown product', unit: { shortName: '', allowDecimals: true } },
        qty: fromMilli(i.qty),
        listPrice: fromPaisa(i.listPrice),
        unitPrice: fromPaisa(i.unitPrice),
        priceOverridden: i.priceOverridden,
        discount: fromPaisa(i.discount),
        lineTotal: fromPaisa(i.lineTotal),
        returnedQty: fromMilli(i.returnedQty),
      };
    }),
    subtotal: fromPaisa(s.subtotal),
    discount: fromPaisa(s.discount),
    vatRate: fromRate(s.vatRate),
    vatAmount: fromPaisa(s.vatAmount),
    extraCharges: fromPaisa(s.extraCharges),
    costTotal: isStaff(actor) ? null : fromPaisa(s.costTotal),
    note: s.note,
    payments: payments.map((pay) => ({
      id: String(pay._id),
      paymentNo: pay.paymentNo,
      date: pay.date,
      method: pay.method,
      amount: fromPaisa(pay.allocations.filter((a) => a.docType === 'SALE' && String(a.docId) === String(s._id)).reduce((sum, a) => sum + a.amount, 0)),
      reference: pay.reference,
      status: pay.status,
    })),
    void: s.void ? { reason: s.void.reason, by: nameOf(s.void.by) ?? 'Unknown', at: s.void.at.toISOString() } : null,
    createdAt: s.createdAt.toISOString(),
  };
}

const MOBILE: readonly PaymentMethod[] = ['BKASH', 'NAGAD', 'ROCKET', 'OTHER_MOBILE'];
const BANK: readonly PaymentMethod[] = ['BANK', 'CHEQUE'];

/** Today's active sales and the money taken for them at the counter (trd.md §6.4). */
export async function todaySummary(): Promise<TodaySummary> {
  const date = todayBizDate();
  const [sales] = await Sale.aggregate<{ count: number; total: number; paid: number }>([
    { $match: { date, status: 'ACTIVE' } },
    { $group: { _id: null, count: { $sum: 1 }, total: { $sum: '$total' }, paid: { $sum: '$paidAmount' } } },
  ]);
  const byMethod = await Payment.aggregate<{ _id: PaymentMethod; amount: number }>([
    { $match: { date, direction: 'IN', status: 'ACTIVE', 'allocations.docType': 'SALE' } },
    { $group: { _id: '$method', amount: { $sum: '$amount' } } },
  ]);
  const sum = (pick: (m: PaymentMethod) => boolean) => byMethod.filter((m) => pick(m._id)).reduce((s, m) => s + m.amount, 0);
  return {
    date,
    count: sales?.count ?? 0,
    total: fromPaisa(sales?.total ?? 0),
    cash: fromPaisa(sum((m) => m === 'CASH')),
    bank: fromPaisa(sum((m) => BANK.includes(m))),
    mobile: fromPaisa(sum((m) => MOBILE.includes(m))),
    due: fromPaisa(Math.max(0, (sales?.total ?? 0) - (sales?.paid ?? 0))),
  };
}

export async function posConfig(): Promise<PosConfig> {
  const vat = await settings.get('vat');
  return { vat: { defaultRate: fromRate(vat.defaultRate), allowedRates: vat.allowedRates.map(fromRate) } };
}
