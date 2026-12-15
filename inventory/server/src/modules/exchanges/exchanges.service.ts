/**
 * Return as exchange (prd.md FR-A5-01…03, schema.md §5 exchanges, trd.md §6.4 `/exchanges`,
 * app-flow.md §4.5). One transaction:
 * - each returned line raises the sale line's `returnedQty` (conditional, so two exchanges can't
 *   return the same unit) and comes back at the cost it left with: GOOD into saleable stock,
 *   FAULTY into damaged stock with a HELD damage record;
 * - replacements leave saleable stock at the average cost (EXCHANGE_OUT);
 * - difference = replacements (tier price + the sale's VAT rate) − returned (their paid share),
 *   owner's choices 2026-12-13. Above 0 the customer pays (receipts MR-…, due only for a named
 *   customer); below 0 it is the customer's credit, or a refund request for Admin.
 * The customer's ledger gets one EXCHANGE_DIFF entry for the difference.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { exchangeTotals, paymentStatus, returnValue, saleLineNets } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import type { ExchangeSettlement } from '@shared/enums';
import type { CreateExchangeInput, ExchangeListItem, ExchangeListQuery, ExchangeView, ExchangeVoidInput, ReturnableSale } from '@shared/schemas/exchanges';
import { COST_PER_PAISA, fromMilli, fromPaisa, fromRate } from '@shared/units';
import { withTx } from '../../lib/db';
import type { DocRef } from '../../lib/doc-ref';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextCode, nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Customer } from '../customers/customer.model';
import { Damage } from '../damages/damage.model';
import * as damages from '../damages/damages.service';
import * as ledger from '../ledger/ledger.service';
import { Payment } from '../payments/payment.model';
import { creditOf } from '../payments/payments.service';
import { isWhole, wholeQtyError } from '../products/products.service';
import { Refund } from '../refunds/refund.model';
import * as refunds from '../refunds/refunds.service';
import { Sale, type SaleDoc } from '../sales/sale.model';
import { isStaff, productsById, tierPrice, type ProductInfo } from '../sales/sales.service';
import * as stock from '../stock/stock.service';
import { User } from '../users/user.model';
import { Exchange, type ExchangeDoc, type ReturnLine } from './exchange.model';

const ENTITY = 'Exchange';
const yearOf = (bizDate: string): string => bizDate.slice(0, 4);
const fieldError = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);
const productRef = (p: ProductInfo | undefined, id: Types.ObjectId) =>
  p ? { id: String(p._id), code: p.code, name: p.name, unit: p.unit } : { id: String(id), code: '?', name: 'Unknown product', unit: { shortName: '', allowDecimals: true } };

/** What each sale line was paid at (paisa), in item order. */
const netsOf = (sale: Pick<SaleDoc, 'items' | 'discount' | 'vatAmount'>): number[] =>
  saleLineNets(
    sale.items.map((i) => i.lineTotal),
    sale.discount,
    sale.vatAmount,
  );

/** The settlements a difference allows. */
function settlementsFor(difference: number): readonly ExchangeSettlement[] {
  if (difference > 0) return ['CUSTOMER_PAYS'];
  if (difference < 0) return ['CUSTOMER_CREDIT', 'REFUND_REQUESTED'];
  return ['EVEN'];
}

// ---------- finding the sale ----------
type CustomerHead = { _id: Types.ObjectId; code: string; name: string; phone?: string | null };
const customerRef = (c: CustomerHead | undefined, id: Types.ObjectId) =>
  c ? { id: String(c._id), code: c.code, name: c.name, phone: c.phone ?? null } : { id: String(id), code: '?', name: 'Unknown customer', phone: null };

/**
 * GET /exchanges/returnable?q: active sales whose number starts with `q`, or whose customer's or
 * walk-in's phone does (owner's choice 2026-12-13: staff find older sales here, not in Sales).
 */
export async function returnable(q: string): Promise<ReturnableSale[]> {
  const text = escapeRegex(q.trim());
  const byPhone = await Customer.find({ phone: new RegExp(`^${text}`) }, { _id: 1 }).limit(50).lean();
  const sales = await Sale.find({
    status: 'ACTIVE',
    $or: [
      { saleNo: new RegExp(`^${text.toUpperCase()}`) },
      { 'walkIn.phone': new RegExp(`^${text}`) },
      ...(byPhone.length ? [{ customer: { $in: byPhone.map((c) => c._id) } }] : []),
    ],
  })
    .sort({ date: -1, createdAt: -1, _id: -1 })
    .limit(10)
    .lean();
  const [products, customers] = await Promise.all([
    productsById(sales.flatMap((s) => s.items.map((i) => i.product))),
    Customer.find({ _id: { $in: sales.flatMap((s) => (s.customer ? [s.customer] : [])) } }, { code: 1, name: 1, phone: 1 }).lean(),
  ]);
  const customerOf = new Map(customers.map((c) => [String(c._id), c]));
  return sales.map((s) => {
    const nets = netsOf(s);
    return {
      id: String(s._id),
      saleNo: s.saleNo,
      date: s.date,
      customer: s.customer ? customerRef(customerOf.get(String(s.customer)), s.customer) : null,
      walkIn: { name: s.walkIn.name, phone: s.walkIn.phone },
      priceTier: s.priceTier,
      vatRate: fromRate(s.vatRate),
      total: fromPaisa(s.total),
      lines: s.items.map((i, index) => ({
        saleItemId: String(i._id),
        product: productRef(products.get(String(i.product)), i.product),
        qty: fromMilli(i.qty),
        unitPrice: fromPaisa(i.unitPrice),
        returnedQty: fromMilli(i.returnedQty),
        returnable: fromMilli(i.qty - i.returnedQty),
        net: fromPaisa(nets[index] ?? 0),
      })),
    };
  });
}

// ---------- create ----------
/** A walk-in owed money becomes a customer (owner's choice 2026-12-13); a known phone reuses theirs. */
async function customerForWalkIn(newCustomer: CreateExchangeInput['newCustomer'], actor: Actor, session: ClientSession): Promise<Types.ObjectId> {
  if (!newCustomer) throw fieldError('newCustomer.name', 'Enter the customer’s name and phone: the money is owed to them');
  const known = await Customer.findOne({ phone: newCustomer.phone }, { _id: 1, isActive: 1 }).session(session).lean();
  if (known) {
    if (!known.isActive) throw fieldError('newCustomer.phone', 'This phone belongs to an inactive customer. Make them active first.');
    return known._id;
  }
  const _id = new mongoose.Types.ObjectId();
  const code = await nextCode('CUS', session);
  await Customer.create(
    [{ _id, code, name: newCustomer.name, nameLower: newCustomer.name.toLowerCase(), type: 'RETAIL', phone: newCustomer.phone, createdBy: actor.id }],
    { session },
  );
  await audit.record({ actor: actor.id, action: 'CREATE', entity: 'Customer', entityId: _id, after: { code, name: newCustomer.name, type: 'RETAIL', from: 'exchange' } }, session);
  return _id;
}

export async function create(input: CreateExchangeInput, actor: Actor): Promise<ExchangeView> {
  if (input.date > todayBizDate()) throw fieldError('date', 'An exchange can’t be dated in the future');
  const id = await withTx(async (session) => {
    const sale = await Sale.findById(input.saleId).session(session).lean();
    if (!sale) throw fieldError('saleId', 'Pick the sale the goods came from');
    if (sale.status === 'VOIDED') throw new AppError('BUSINESS_RULE', `${sale.saleNo} is voided, so nothing can come back against it.`);
    if (input.date < sale.date) throw fieldError('date', `The exchange can’t be dated before ${sale.saleNo}`);

    const products = await productsById([...sale.items.map((i) => i.product), ...input.issueLines.map((l) => l.productId)], session);
    const nets = netsOf(sale);
    const returns = input.returnLines.map((l, i) => {
      const at = `returnLines.${String(i)}`;
      const index = sale.items.findIndex((it) => String(it._id) === l.saleItemId);
      const item = sale.items[index];
      if (!item) throw fieldError(`${at}.saleItemId`, `This line is not on ${sale.saleNo}`);
      const p = products.get(String(item.product));
      if (p && !p.unit.allowDecimals && !isWhole(l.qty)) throw wholeQtyError(`${at}.qty`, p.unit);
      const left = item.qty - item.returnedQty;
      if (l.qty > left) {
        throw new AppError('OVER_RETURN', 'That is more than can come back.', [
          { path: `${at}.qty`, message: left > 0 ? `Only ${fromMilli(left)} can come back` : 'All of it has already come back' },
        ]);
      }
      return { ...l, item, amount: returnValue(nets[index] ?? 0, item.qty, item.returnedQty, l.qty) };
    });
    const issues = input.issueLines.map((l, i) => {
      const at = `issueLines.${String(i)}`;
      const p = products.get(l.productId);
      if (!p) throw fieldError(`${at}.productId`, 'Pick a product');
      if (!p.isActive) throw fieldError(`${at}.productId`, `${p.code} is inactive`);
      if (!p.unit.allowDecimals && !isWhole(l.qty)) throw wholeQtyError(`${at}.qty`, p.unit);
      if (l.unitPrice !== tierPrice(p, sale.priceTier) && isStaff(actor) && l.unitPrice * COST_PER_PAISA < p.avgCost) {
        throw fieldError(`${at}.unitPrice`, 'That is below cost. Ask a Manager to change the price.');
      }
      return { ...l, product: p };
    });

    const totals = exchangeTotals({ returnValues: returns.map((r) => r.amount), issueLines: input.issueLines, vatRate: sale.vatRate });
    const difference = totals.difference;
    if (!settlementsFor(difference).includes(input.settlement)) {
      throw new AppError('BUSINESS_RULE', `The difference is now ৳ ${fromPaisa(difference)}. Check the amounts and save again.`, [
        { path: 'settlement', message: 'Doesn’t match the difference' },
      ]);
    }

    // Who the difference is between: the sale's customer, or a walk-in owed money added as one.
    const customerId = sale.customer ?? (difference < 0 ? await customerForWalkIn(input.newCustomer, actor, session) : null);
    // Every credit change writes the customer, so two documents using the same credit can't both commit.
    if (customerId) await Customer.updateOne({ _id: customerId }, { $currentDate: { updatedAt: true } }, { session });
    const paid = input.payments.reduce((s, p) => s + p.amount, 0);
    if (difference > 0) {
      if (paid > difference) throw new AppError('OVER_PAYMENT', 'The payments are more than the difference. Give the rest back as change.');
      const due = difference - paid;
      if (!customerId && due > 0) throw new AppError('BUSINESS_RULE', 'A walk-in pays the difference in full.');
      if (customerId && due > 0) {
        const c = await Customer.findById(customerId, { name: 1, creditLimit: 1, balance: 1 }).session(session).lean();
        if (c && c.creditLimit !== null && c.balance + due > c.creditLimit) {
          const message = `This takes ${c.name} past their credit limit of ৳ ${fromPaisa(c.creditLimit)} (they would owe ৳ ${fromPaisa(c.balance + due)}).`;
          if (isStaff(actor)) throw new AppError('BUSINESS_RULE', `${message} Ask a Manager.`);
          if (!input.confirmOverLimit) throw new AppError('BUSINESS_RULE', message, [{ path: 'confirmOverLimit', message: 'Confirm to go past the credit limit' }]);
        }
      }
    }

    const _id = new mongoose.Types.ObjectId();
    const exchangeNo = await nextDocNumber('EXC', yearOf(input.date), session);
    const ref: DocRef = { type: 'EXCHANGE', id: _id, no: exchangeNo };
    const ctx = { type: 'EXCHANGE_IN' as const, ref, date: input.date, note: input.reason, actor: actor.id };

    for (const r of returns) {
      const res = await Sale.updateOne(
        { _id: sale._id, status: 'ACTIVE', items: { $elemMatch: { _id: r.item._id, returnedQty: r.item.returnedQty } } },
        { $inc: { 'items.$.returnedQty': r.qty } },
        { session },
      );
      if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', `${sale.saleNo} was just changed by someone else. Reload and try again.`);
    }
    const good = returns.filter((r) => r.condition === 'GOOD');
    const faulty = returns.filter((r) => r.condition === 'FAULTY');
    if (good.length) await stock.stockIn(good.map((r) => ({ product: r.item.product, qty: r.qty, unitCost: r.item.unitCost })), ctx, session);
    if (faulty.length) {
      await stock.stockIn(
        faulty.map((r) => ({ product: r.item.product, qty: r.qty, unitCost: r.item.unitCost, bucket: 'DAMAGED' as const })),
        ctx,
        session,
      );
    }
    const damageIds = await damages.recordFromExchange(
      faulty.map((r) => ({ product: r.item.product, qty: r.qty, unitCost: r.item.unitCost, type: r.damageType ?? 'DEFECTIVE' })),
      { exchange: _id, exchangeNo, date: input.date, reason: input.reason, actor: actor.id },
      session,
    );
    const damageOf = new Map(faulty.map((r, i) => [r.saleItemId, damageIds[i] ?? null]));

    let issueCosts = new Map<string, number>();
    if (issues.length) {
      try {
        const moved = await stock.stockOut(
          issues.map((l) => ({ product: l.product._id, qty: l.qty })),
          { ...ctx, type: 'EXCHANGE_OUT' },
          session,
        );
        issueCosts = new Map(moved.map((m) => [String(m.product), m.unitCost]));
      } catch (err) {
        if (err instanceof AppError && err.code === 'INSUFFICIENT_STOCK') {
          const details = (err.details ?? []).map((d) => {
            const index = issues.findIndex((l) => l.productId === d.productId);
            return { ...d, path: index >= 0 ? `issueLines.${String(index)}.qty` : d.path };
          });
          throw new AppError('INSUFFICIENT_STOCK', err.message, details);
        }
        throw err;
      }
    }

    const returnLines: ReturnLine[] = returns.map((r) => ({
      saleItemId: r.item._id,
      product: r.item.product,
      qty: r.qty,
      amount: r.amount,
      unitCost: r.item.unitCost,
      condition: r.condition,
      damageType: r.condition === 'FAULTY' ? (r.damageType ?? null) : null,
      damage: damageOf.get(r.saleItemId) ?? null,
    }));
    await Exchange.create(
      [
        {
          _id,
          exchangeNo,
          sale: sale._id,
          customer: customerId,
          walkIn: sale.customer ? { name: null, phone: null } : sale.walkIn,
          date: input.date,
          returnLines,
          issueLines: issues.map((l, i) => ({
            product: l.product._id,
            qty: l.qty,
            unitPrice: l.unitPrice,
            amount: totals.issueAmounts[i] ?? 0,
            unitCost: issueCosts.get(String(l.product._id)) ?? 0,
          })),
          returnTotal: totals.returnTotal,
          issueSubtotal: totals.issueSubtotal,
          vatRate: sale.vatRate,
          issueVat: totals.issueVat,
          issueTotal: totals.issueTotal,
          difference,
          settlement: input.settlement,
          paidAmount: paid,
          paymentStatus: paymentStatus(Math.max(0, difference), paid),
          reason: input.reason,
          createdBy: actor.id,
        },
      ],
      { session },
    );

    if (customerId && difference !== 0) {
      await ledger.post(
        [{ partyType: 'CUSTOMER', party: customerId, kind: 'EXCHANGE_DIFF', debit: Math.max(0, difference), credit: Math.max(0, -difference), date: input.date, ref }],
        session,
        actor.id,
      );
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
            party: customerId,
            date: input.date,
            method: p.method,
            amount: p.amount,
            reference: p.reference,
            note: `Paid with ${exchangeNo}`,
            allocations: [{ docType: 'EXCHANGE', docId: _id, amount: p.amount }],
            createdBy: actor.id,
          },
        ],
        { session },
      );
      if (customerId) {
        await ledger.post(
          [{ partyType: 'CUSTOMER', party: customerId, kind: 'PAYMENT_IN', credit: p.amount, date: input.date, ref: { type: 'PAYMENT', id: paymentId, no: paymentNo } }],
          session,
          actor.id,
        );
      }
    }
    if (input.settlement === 'REFUND_REQUESTED' && customerId) {
      await refunds.openRequest(
        { customer: customerId, exchange: _id, amount: -difference, reason: input.reason ?? `Refund for ${exchangeNo}`, about: exchangeNo, actor: actor.id },
        session,
      );
    }
    await audit.record(
      {
        actor: actor.id,
        action: 'CREATE',
        entity: ENTITY,
        entityId: _id,
        after: { exchangeNo, saleNo: sale.saleNo, returned: totals.returnTotal, issued: totals.issueTotal, difference, settlement: input.settlement, paid },
      },
      session,
    );
    return _id;
  });
  return get(String(id), actor);
}

// ---------- void ----------
/**
 * Admin (records.void). Undoes everything: stock and damage, the ledger entry, the sale lines'
 * returned qty, and the money receipts taken with it (the money is handed back, as for a sale).
 * Refused while a refund from it waits or after it was paid, after its damage was dealt with, and
 * when the credit it gave has been used.
 */
export async function voidExchange(exchangeId: string, input: ExchangeVoidInput, actor: Actor): Promise<ExchangeView> {
  await withTx(async (session) => {
    const x = await Exchange.findById(exchangeId).session(session).lean();
    if (!x) throw notFound('Exchange');
    if (x.status === 'VOIDED') throw new AppError('BUSINESS_RULE', 'This exchange is already voided.');
    const refund = await Refund.findOne({ exchange: x._id, status: { $in: ['REQUESTED', 'APPROVED'] } }, { refundNo: 1, status: 1 }).session(session).lean();
    if (refund?.status === 'REQUESTED') throw new AppError('BUSINESS_RULE', `Refund ${refund.refundNo} from this exchange is waiting for a decision. Reject it first.`);
    if (refund) throw new AppError('BUSINESS_RULE', `Refund ${refund.refundNo} from this exchange has been paid out, so it can’t be voided.`);
    const payments = await Payment.find({ 'allocations.docType': 'EXCHANGE', 'allocations.docId': x._id, status: 'ACTIVE' }).session(session).lean();
    const shared = payments.find((p) => p.allocations.some((a) => !(a.docType === 'EXCHANGE' && String(a.docId) === String(x._id))));
    if (shared) throw new AppError('BUSINESS_RULE', `Receipt ${shared.paymentNo} also pays other documents. Void that receipt first.`);
    const withCredit = payments.find((p) => p.allocations.reduce((sum, a) => sum + a.amount, 0) < p.amount);
    if (withCredit) throw new AppError('BUSINESS_RULE', `Receipt ${withCredit.paymentNo} also holds the customer's credit. Void that receipt first.`);
    if (x.customer) await Customer.updateOne({ _id: x.customer }, { $currentDate: { updatedAt: true } }, { session });

    const date = todayBizDate();
    await damages.voidForExchange(x._id, session);
    await stock.reverse({ type: 'EXCHANGE', id: x._id }, { date, note: input.reason, actor: actor.id }, session);
    await ledger.reverse({ type: 'EXCHANGE', id: x._id }, { date, note: input.reason }, session, actor.id);
    const voidInfo = { reason: input.reason, by: new mongoose.Types.ObjectId(actor.id), at: new Date() };
    for (const p of payments) {
      await ledger.reverse({ type: 'PAYMENT', id: p._id }, { date, note: input.reason }, session, actor.id);
      await Payment.updateOne({ _id: p._id, status: 'ACTIVE' }, { $set: { status: 'VOIDED', void: voidInfo } }, { session });
    }
    for (const l of x.returnLines) {
      await Sale.updateOne({ _id: x.sale, 'items._id': l.saleItemId }, { $inc: { 'items.$.returnedQty': -l.qty } }, { session });
    }
    const res = await Exchange.updateOne({ _id: x._id, status: 'ACTIVE' }, { $set: { status: 'VOIDED', void: voidInfo } }, { session });
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', 'This exchange is already voided.');
    if (x.customer && (await creditOf(x.customer, session)) < 0) {
      throw new AppError('BUSINESS_RULE', 'The credit from this exchange has already been used. Void the receipt that used it first.');
    }
    await audit.record(
      {
        actor: actor.id,
        action: 'VOID',
        entity: ENTITY,
        entityId: x._id,
        reason: input.reason,
        before: { exchangeNo: x.exchangeNo, difference: x.difference, paid: x.paidAmount, receipts: payments.map((p) => p.paymentNo) },
      },
      session,
    );
  });
  return get(exchangeId, actor);
}

// ---------- reading ----------
type ExchangeRow = ExchangeDoc & { _id: Types.ObjectId };

async function userNames(ids: readonly (Types.ObjectId | null | undefined)[]): Promise<(id: Types.ObjectId | null | undefined) => string | null> {
  const present = ids.filter((u): u is Types.ObjectId => Boolean(u));
  const users = await User.find({ _id: { $in: present } }, { name: 1 }).lean();
  const byId = new Map(users.map((u) => [String(u._id), u.name]));
  return (id) => (id ? (byId.get(String(id)) ?? null) : null);
}

/** Builds list rows for `rows`, with their sale numbers, customers and makers looked up once. */
async function rowMaker(rows: readonly ExchangeRow[]): Promise<(x: ExchangeRow) => ExchangeListItem> {
  const [sales, customers, nameOf] = await Promise.all([
    Sale.find({ _id: { $in: rows.map((r) => r.sale) } }, { saleNo: 1 }).lean(),
    Customer.find({ _id: { $in: rows.flatMap((r) => (r.customer ? [r.customer] : [])) } }, { code: 1, name: 1, phone: 1 }).lean(),
    userNames(rows.map((r) => r.createdBy)),
  ]);
  const saleNoOf = new Map(sales.map((s) => [String(s._id), s.saleNo]));
  const customerOf = new Map(customers.map((c) => [String(c._id), c]));
  return (x) => ({
    id: String(x._id),
    exchangeNo: x.exchangeNo,
    date: x.date,
    sale: { id: String(x.sale), saleNo: saleNoOf.get(String(x.sale)) ?? '?' },
    customer: x.customer ? customerRef(customerOf.get(String(x.customer)), x.customer) : null,
    returnTotal: fromPaisa(x.returnTotal),
    issueTotal: fromPaisa(x.issueTotal),
    difference: fromPaisa(x.difference),
    settlement: x.settlement,
    paidAmount: fromPaisa(x.paidAmount),
    due: fromPaisa(Math.max(0, x.difference - x.paidAmount)),
    status: x.status,
    createdBy: nameOf(x.createdBy),
  });
}

/**
 * Newest first. `q` matches the start of the exchange or sale number, or the customer's phone.
 * Showroom staff see only today's, as with sales.
 */
export async function list(q: ExchangeListQuery, actor: Actor): Promise<{ rows: ExchangeListItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.saleId) filter.sale = new mongoose.Types.ObjectId(q.saleId);
  if (q.customerId) filter.customer = new mongoose.Types.ObjectId(q.customerId);
  if (q.settlement) filter.settlement = q.settlement;
  if (q.status) filter.status = q.status;
  if (isStaff(actor)) filter.date = todayBizDate();
  else if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.q) {
    const text = escapeRegex(q.q.trim());
    const [sales, byPhone] = await Promise.all([
      Sale.find({ saleNo: new RegExp(`^${text.toUpperCase()}`) }, { _id: 1 }).limit(50).lean(),
      Customer.find({ phone: new RegExp(`^${text}`) }, { _id: 1 }).limit(50).lean(),
    ]);
    filter.$or = [
      { exchangeNo: new RegExp(`^${text.toUpperCase()}`) },
      ...(sales.length ? [{ sale: { $in: sales.map((s) => s._id) } }] : []),
      ...(byPhone.length ? [{ customer: { $in: byPhone.map((c) => c._id) } }] : []),
    ];
  }
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    Exchange.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Exchange.countDocuments(filter),
  ]);
  const toRow = await rowMaker(rows);
  return { rows: rows.map(toRow), total };
}

export async function get(id: string, actor: Actor): Promise<ExchangeView> {
  const x = await Exchange.findById(id).lean();
  if (!x) throw notFound('Exchange');
  if (isStaff(actor) && x.date !== todayBizDate()) throw notFound('Exchange');
  const [toRow, products, payments, refund, damageRows, nameOf] = await Promise.all([
    rowMaker([x]),
    productsById([...x.returnLines.map((l) => l.product), ...x.issueLines.map((l) => l.product)]),
    Payment.find({ 'allocations.docType': 'EXCHANGE', 'allocations.docId': x._id }).sort({ date: 1, createdAt: 1 }).lean(),
    Refund.findOne({ exchange: x._id }, { refundNo: 1, status: 1 }).sort({ createdAt: -1 }).lean(),
    Damage.find({ _id: { $in: x.returnLines.flatMap((l) => (l.damage ? [l.damage] : [])) } }, { damageNo: 1 }).lean(),
    userNames([x.void?.by]),
  ]);
  const damageNoOf = new Map(damageRows.map((d) => [String(d._id), d.damageNo]));
  return {
    ...toRow(x),
    walkIn: { name: x.walkIn.name, phone: x.walkIn.phone },
    returnLines: x.returnLines.map((l) => ({
      saleItemId: String(l.saleItemId),
      product: productRef(products.get(String(l.product)), l.product),
      qty: fromMilli(l.qty),
      condition: l.condition,
      amount: fromPaisa(l.amount),
      damage: l.damage ? { id: String(l.damage), damageNo: damageNoOf.get(String(l.damage)) ?? '?' } : null,
    })),
    issueLines: x.issueLines.map((l) => ({
      product: productRef(products.get(String(l.product)), l.product),
      qty: fromMilli(l.qty),
      unitPrice: fromPaisa(l.unitPrice),
      amount: fromPaisa(l.amount),
    })),
    issueSubtotal: fromPaisa(x.issueSubtotal),
    vatRate: fromRate(x.vatRate),
    issueVat: fromPaisa(x.issueVat),
    paymentStatus: x.paymentStatus,
    payments: payments.map((p) => ({
      id: String(p._id),
      paymentNo: p.paymentNo,
      date: p.date,
      method: p.method,
      amount: fromPaisa(p.allocations.filter((a) => a.docType === 'EXCHANGE' && String(a.docId) === String(x._id)).reduce((s, a) => s + a.amount, 0)),
      reference: p.reference,
      status: p.status,
    })),
    refund: refund ? { id: String(refund._id), refundNo: refund.refundNo, status: refund.status } : null,
    reason: x.reason,
    void: x.void ? { reason: x.void.reason, by: nameOf(x.void.by) ?? 'Unknown', at: x.void.at.toISOString() } : null,
    createdAt: x.createdAt.toISOString(),
  };
}
