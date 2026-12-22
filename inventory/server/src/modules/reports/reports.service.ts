/**
 * Inventory reports (prd.md FR-A8-03; trd.md §6.4, §5.3). Read only. Every report counts the active
 * documents dated in its range (a voided one never does); dues come from the ledger, where a void's
 * reversal nets it out, and stock from the saleable-stock history.
 */
import type mongoose from 'mongoose';
import { costValue } from '@shared/calc';
import {
  DAMAGE_TYPE_LABELS,
  EXCHANGE_SETTLEMENT_LABELS,
  PAYMENT_METHOD_LABELS,
  type DamageState,
  type PartyType,
  type PaymentMethod,
} from '@shared/enums';
import type {
  DailyReport,
  DamagesReport,
  ExchangesReport,
  ExpensesReport,
  InvReport,
  PartyDuesReport,
  ProfitLossReport,
  PurchasesReport,
  ReportRange,
  SalesByCategoryReport,
  SalesReport,
  StockReport,
} from '@shared/schemas/reports';
import { fromCost, fromMilli, fromPaisa } from '@shared/units';
import { Category } from '../categories/category.model';
import { Customer } from '../customers/customer.model';
import { Damage } from '../damages/damage.model';
import { Exchange, type ExchangeDoc } from '../exchanges/exchange.model';
import { Expense, ExpenseCategory } from '../expenses/expense.model';
import { LedgerEntry } from '../ledger/ledger-entry.model';
import { Payment } from '../payments/payment.model';
import { Product } from '../products/product.model';
import { Purchase } from '../purchases/purchase.model';
import { Sale, type SaleDoc } from '../sales/sale.model';
import { StockMovement } from '../stock/stock-movement.model';
import { Supplier } from '../suppliers/supplier.model';
import { Unit } from '../units/unit.model';

type Id = mongoose.Types.ObjectId;
const inRange = (r: ReportRange) => ({ $gte: r.from, $lte: r.to });
const ACTIVE = 'ACTIVE';

const DAMAGE_STATE_LABELS: Record<DamageState, string> = {
  HELD: 'Held',
  RETURNED_TO_SUPPLIER: 'Returned to supplier',
  WRITTEN_OFF: 'Written off',
  RESTORED: 'Restored',
};

// ── Shared look-ups ─────────────────────────────────────────────────────────────────────────────

async function customersOf(ids: (Id | null)[]) {
  const list = await Customer.find({ _id: { $in: ids.filter((x) => x) } }, { code: 1, name: 1 }).lean();
  return new Map(list.map((c) => [String(c._id), c]));
}
type CustomerMap = Awaited<ReturnType<typeof customersOf>>;

/** A sale's or exchange's customer: the party, or the walk-in by name. */
function buyerOf(
  doc: { customer: Id | null; walkIn: { name: string | null } },
  customers: CustomerMap,
): { id: string | null; code: string | null; name: string } {
  if (doc.customer) {
    const c = customers.get(String(doc.customer));
    return { id: String(doc.customer), code: c?.code ?? null, name: c?.name ?? 'Unknown' };
  }
  return { id: null, code: null, name: doc.walkIn.name ?? 'Walk-in' };
}

async function unitNames(ids: readonly unknown[]): Promise<Map<string, string>> {
  const units = await Unit.find({ _id: { $in: ids } }, { shortName: 1 }).lean();
  return new Map(units.map((u) => [String(u._id), u.shortName]));
}

// ── Sales and exchanges ─────────────────────────────────────────────────────────────────────────

type SaleRow = SaleDoc & { _id: Id };
type ExchangeRow = ExchangeDoc & { _id: Id };

const salesIn = (r: ReportRange): Promise<SaleRow[]> =>
  Sale.find({ status: ACTIVE, date: inRange(r) })
    .sort({ date: 1, saleNo: 1 })
    .lean();
const exchangesIn = (r: ReportRange): Promise<ExchangeRow[]> =>
  Exchange.find({ status: ACTIVE, date: inRange(r) })
    .sort({ date: 1, exchangeNo: 1 })
    .lean();

export async function sales(r: ReportRange): Promise<SalesReport> {
  const list = await salesIn(r);
  const customers = await customersOf(list.map((s) => s.customer));
  const t = { net: 0, vat: 0, total: 0, paid: 0 };
  const rows = list.map((s) => {
    t.net += s.total - s.vatAmount;
    t.vat += s.vatAmount;
    t.total += s.total;
    t.paid += s.paidAmount;
    return {
      id: String(s._id),
      saleNo: s.saleNo,
      date: s.date,
      customer: buyerOf(s, customers),
      net: fromPaisa(s.total - s.vatAmount),
      vat: fromPaisa(s.vatAmount),
      total: fromPaisa(s.total),
      paid: fromPaisa(s.paidAmount),
    };
  });
  return {
    from: r.from,
    to: r.to,
    rows,
    totals: {
      count: rows.length,
      net: fromPaisa(t.net),
      vat: fromPaisa(t.vat),
      total: fromPaisa(t.total),
      paid: fromPaisa(t.paid),
    },
  };
}

/** The sales behind some exchanges, by id (their lines and totals value what came back). */
async function salesOf(exchanges: ExchangeRow[]): Promise<Map<string, SaleRow>> {
  if (exchanges.length === 0) return new Map();
  const list: SaleRow[] = await Sale.find({ _id: { $in: exchanges.map((e) => e.sale) } }).lean();
  return new Map(list.map((s) => [String(s._id), s]));
}

/**
 * A returned line without its VAT share (owner, 2026-12-22). Its amount is the net paid share
 * (trd.md §5.3): line total less its part of the discount, plus its part of the VAT. So the VAT
 * share comes off at the sale's own taxable : VAT ratio. Extra charges are never refunded.
 */
function returnWithoutVat(amount: number, sale: SaleRow | undefined): number {
  if (!sale || sale.vatAmount === 0) return amount;
  const taxable = sale.total - sale.vatAmount - sale.extraCharges;
  const paidBase = taxable + sale.vatAmount;
  if (paidBase <= 0) return amount;
  return Math.round((amount * taxable) / paidBase);
}

export async function salesByCategory(r: ReportRange): Promise<SalesByCategoryReport> {
  const [list, exchangeList] = await Promise.all([salesIn(r), exchangesIn(r)]);
  const sold = await salesOf(exchangeList);
  const lines: { product: Id; qty: number; amount: number }[] = [];
  for (const s of list)
    for (const i of s.items) lines.push({ product: i.product, qty: i.qty, amount: i.lineTotal });
  for (const e of exchangeList) {
    for (const l of e.issueLines) lines.push({ product: l.product, qty: l.qty, amount: l.amount });
    const items = new Map((sold.get(String(e.sale))?.items ?? []).map((i) => [String(i._id), i]));
    for (const l of e.returnLines) {
      const item = items.get(String(l.saleItemId));
      // The returned share of the sale line as it was sold (line discount in, no VAT)
      const amount = item ? Math.round((item.lineTotal * l.qty) / item.qty) : 0;
      lines.push({ product: l.product, qty: -l.qty, amount: -amount });
    }
  }
  const products = await Product.find({ _id: { $in: lines.map((l) => l.product) } }, { category: 1 }).lean();
  const categoryOf = new Map(products.map((p) => [String(p._id), String(p.category)]));
  const sums = new Map<string, { qty: number; amount: number }>();
  for (const l of lines) {
    const id = categoryOf.get(String(l.product)) ?? '';
    const s = sums.get(id) ?? { qty: 0, amount: 0 };
    s.qty += l.qty;
    s.amount += l.amount;
    sums.set(id, s);
  }
  const categories = await Category.find(
    { _id: { $in: [...sums.keys()].filter((x) => x) } },
    { name: 1 },
  ).lean();
  const nameOf = new Map(categories.map((c) => [String(c._id), c.name]));
  const rows = [...sums.entries()]
    .map(([id, s]) => ({ id, name: nameOf.get(id) ?? 'Unknown', qty: s.qty, amount: s.amount }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  return {
    from: r.from,
    to: r.to,
    rows: rows.map((x) => ({ ...x, qty: fromMilli(x.qty), amount: fromPaisa(x.amount) })),
    total: fromPaisa(rows.reduce((s, x) => s + x.amount, 0)),
  };
}

export async function exchanges(r: ReportRange): Promise<ExchangesReport> {
  const list = await exchangesIn(r);
  const [customers, sold] = await Promise.all([customersOf(list.map((e) => e.customer)), salesOf(list)]);
  const t = { returned: 0, issued: 0, difference: 0 };
  const rows = list.map((e) => {
    t.returned += e.returnTotal;
    t.issued += e.issueTotal;
    t.difference += e.difference;
    return {
      id: String(e._id),
      exchangeNo: e.exchangeNo,
      date: e.date,
      saleNo: sold.get(String(e.sale))?.saleNo ?? '?',
      customer: buyerOf(e, customers),
      returned: fromPaisa(e.returnTotal),
      issued: fromPaisa(e.issueTotal),
      difference: fromPaisa(e.difference),
      settlement: EXCHANGE_SETTLEMENT_LABELS[e.settlement],
    };
  });
  return {
    from: r.from,
    to: r.to,
    rows,
    totals: {
      count: rows.length,
      returned: fromPaisa(t.returned),
      issued: fromPaisa(t.issued),
      difference: fromPaisa(t.difference),
    },
  };
}

// ── Purchases, stock, damage ────────────────────────────────────────────────────────────────────

export async function purchases(r: ReportRange): Promise<PurchasesReport> {
  const list = await Purchase.find({ status: ACTIVE, date: inRange(r) })
    .sort({ date: 1, purchaseNo: 1 })
    .lean();
  const suppliers = await Supplier.find(
    { _id: { $in: list.map((p) => p.supplier) } },
    { code: 1, name: 1 },
  ).lean();
  const supplierOf = new Map(suppliers.map((s) => [String(s._id), s]));
  const t = { vat: 0, total: 0, paid: 0 };
  const rows = list.map((p) => {
    const s = supplierOf.get(String(p.supplier));
    t.vat += p.vatAmount;
    t.total += p.total;
    t.paid += p.paidAmount;
    return {
      id: String(p._id),
      purchaseNo: p.purchaseNo,
      date: p.date,
      supplier: { id: String(p.supplier), code: s?.code ?? '?', name: s?.name ?? 'Unknown' },
      supplierInvoiceNo: p.supplierInvoiceNo,
      vat: fromPaisa(p.vatAmount),
      total: fromPaisa(p.total),
      paid: fromPaisa(p.paidAmount),
    };
  });
  return {
    from: r.from,
    to: r.to,
    rows,
    totals: { count: rows.length, vat: fromPaisa(t.vat), total: fromPaisa(t.total), paid: fromPaisa(t.paid) },
  };
}

export async function stock(r: ReportRange): Promise<StockReport> {
  const inside = { $gte: ['$date', r.from] };
  const sums = await StockMovement.aggregate<{ _id: Id; opening: number; in: number; out: number }>([
    { $match: { bucket: 'SALEABLE', date: { $lte: r.to } } },
    {
      $group: {
        _id: '$product',
        opening: { $sum: { $cond: [{ $lt: ['$date', r.from] }, '$qty', 0] } },
        in: { $sum: { $cond: [{ $and: [inside, { $gt: ['$qty', 0] }] }, '$qty', 0] } },
        out: { $sum: { $cond: [{ $and: [inside, { $lt: ['$qty', 0] }] }, { $multiply: ['$qty', -1] }, 0] } },
      },
    },
    { $match: { $or: [{ opening: { $ne: 0 } }, { in: { $ne: 0 } }, { out: { $ne: 0 } }] } },
  ]);
  const products = await Product.find(
    { _id: { $in: sums.map((s) => s._id) } },
    { code: 1, name: 1, unit: 1, avgCost: 1 },
  ).lean();
  const units = await unitNames(products.map((p) => p.unit));
  const sumById = new Map(sums.map((s) => [String(s._id), s]));
  let totalValue = 0;
  const rows = products
    .sort((a, b) => a.code.localeCompare(b.code))
    .flatMap((p) => {
      const s = sumById.get(String(p._id));
      if (!s) return [];
      const closing = s.opening + s.in - s.out;
      const value = costValue(closing, p.avgCost);
      totalValue += value;
      return [
        {
          id: String(p._id),
          code: p.code,
          name: p.name,
          unit: units.get(String(p.unit)) ?? '',
          opening: fromMilli(s.opening),
          in: fromMilli(s.in),
          out: fromMilli(s.out),
          closing: fromMilli(closing),
          avgCost: fromCost(p.avgCost),
          value: fromPaisa(value),
        },
      ];
    });
  return { from: r.from, to: r.to, rows, totalValue: fromPaisa(totalValue) };
}

export async function damages(r: ReportRange): Promise<DamagesReport> {
  const list = await Damage.find({ status: ACTIVE, date: inRange(r) })
    .sort({ date: 1, damageNo: 1 })
    .lean();
  const products = await Product.find(
    { _id: { $in: list.map((d) => d.product) } },
    { code: 1, name: 1, unit: 1 },
  ).lean();
  const productOf = new Map(products.map((p) => [String(p._id), p]));
  const units = await unitNames(products.map((p) => p.unit));
  let total = 0;
  const rows = list.map((d) => {
    const p = productOf.get(String(d.product));
    const value = costValue(d.qty, d.unitCost);
    total += value;
    return {
      id: String(d._id),
      damageNo: d.damageNo,
      date: d.date,
      product: {
        id: String(d.product),
        code: p?.code ?? '?',
        name: p?.name ?? 'Unknown',
        unit: p ? (units.get(String(p.unit)) ?? '') : '',
      },
      type: DAMAGE_TYPE_LABELS[d.type],
      source: d.source === 'EXCHANGE' ? 'Exchange' : 'Shelf',
      qty: fromMilli(d.qty),
      value: fromPaisa(value),
      state: DAMAGE_STATE_LABELS[d.state],
    };
  });
  return { from: r.from, to: r.to, rows, totals: { count: rows.length, value: fromPaisa(total) } };
}

// ── Dues and expenses ───────────────────────────────────────────────────────────────────────────

/**
 * Per party: balance before `from`, charged in the range (everything but payments), paid in it
 * (payments, net of their voids) and the closing balance. A customer's balance grows with debits,
 * a supplier's with credits (schema.md §3).
 */
async function partyDues(partyType: PartyType, r: ReportRange): Promise<PartyDuesReport> {
  const effect =
    partyType === 'CUSTOMER' ? { $subtract: ['$debit', '$credit'] } : { $subtract: ['$credit', '$debit'] };
  const inside = { $gte: ['$date', r.from] };
  const isPayment = { $eq: ['$ref.type', 'PAYMENT'] };
  const sums = await LedgerEntry.aggregate<{ _id: Id; opening: number; charged: number; paid: number }>([
    { $match: { partyType, date: { $lte: r.to } } },
    {
      $group: {
        _id: '$party',
        opening: { $sum: { $cond: [{ $lt: ['$date', r.from] }, effect, 0] } },
        charged: { $sum: { $cond: [{ $and: [inside, { $not: [isPayment] }] }, effect, 0] } },
        paid: { $sum: { $cond: [{ $and: [inside, isPayment] }, { $multiply: [effect, -1] }, 0] } },
      },
    },
    { $match: { $or: [{ opening: { $ne: 0 } }, { charged: { $ne: 0 } }, { paid: { $ne: 0 } }] } },
  ]);
  const ids = sums.map((s) => s._id);
  const parties =
    partyType === 'CUSTOMER'
      ? await Customer.find({ _id: { $in: ids } }, { code: 1, name: 1 }).lean()
      : await Supplier.find({ _id: { $in: ids } }, { code: 1, name: 1 }).lean();
  const partyById = new Map(parties.map((p) => [String(p._id), p]));
  const totals = { opening: 0, charged: 0, paid: 0, closing: 0 };
  const rows = sums
    .map((s) => {
      const p = partyById.get(String(s._id));
      const closing = s.opening + s.charged - s.paid;
      totals.opening += s.opening;
      totals.charged += s.charged;
      totals.paid += s.paid;
      totals.closing += closing;
      return {
        id: String(s._id),
        code: p?.code ?? '?',
        name: p?.name ?? 'Unknown',
        opening: fromPaisa(s.opening),
        charged: fromPaisa(s.charged),
        paid: fromPaisa(s.paid),
        closing: fromPaisa(closing),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code));
  return {
    from: r.from,
    to: r.to,
    rows,
    totals: {
      opening: fromPaisa(totals.opening),
      charged: fromPaisa(totals.charged),
      paid: fromPaisa(totals.paid),
      closing: fromPaisa(totals.closing),
    },
  };
}

export const customerDues = (r: ReportRange): Promise<PartyDuesReport> => partyDues('CUSTOMER', r);
export const supplierDues = (r: ReportRange): Promise<PartyDuesReport> => partyDues('SUPPLIER', r);

/** Active expenses dated in the range, with their totals by category (paisa), largest first. */
async function expensesInRange(r: ReportRange) {
  const [list, categories] = await Promise.all([
    Expense.find({ status: ACTIVE, date: inRange(r) })
      .sort({ date: 1, expenseNo: 1 })
      .lean(),
    ExpenseCategory.find({}, { name: 1 }).lean(),
  ]);
  const nameOf = new Map(categories.map((c) => [String(c._id), c.name]));
  const sums = new Map<string, { count: number; amount: number }>();
  for (const e of list) {
    const c = sums.get(String(e.category)) ?? { count: 0, amount: 0 };
    c.count += 1;
    c.amount += e.amount;
    sums.set(String(e.category), c);
  }
  const byCategory = [...sums.entries()]
    .map(([id, c]) => ({ id, name: nameOf.get(id) ?? 'Unknown', ...c }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  return { list, nameOf, byCategory, total: list.reduce((s, e) => s + e.amount, 0) };
}

export async function expenses(r: ReportRange): Promise<ExpensesReport> {
  const { list, nameOf, byCategory, total } = await expensesInRange(r);
  return {
    from: r.from,
    to: r.to,
    byCategory: byCategory.map((c) => ({ ...c, amount: fromPaisa(c.amount) })),
    rows: list.map((e) => ({
      id: String(e._id),
      expenseNo: e.expenseNo,
      date: e.date,
      category: nameOf.get(String(e.category)) ?? 'Unknown',
      method: PAYMENT_METHOD_LABELS[e.method],
      note: e.note,
      amount: fromPaisa(e.amount),
    })),
    total: fromPaisa(total),
  };
}

// ── Profit and loss ─────────────────────────────────────────────────────────────────────────────

/** Damaged goods written off in the range: the write-off movements out of damaged stock, at cost. */
async function writtenOff(r: ReportRange): Promise<number> {
  const moves = await StockMovement.find(
    { type: 'DAMAGE_WRITE_OFF', date: inRange(r) },
    { qty: 1, unitCost: 1 },
  ).lean();
  return moves.reduce((s, m) => s + costValue(Math.abs(m.qty), m.unitCost), 0);
}

/** Profit and loss (owner, 2026-12-22): the rule on `profitLossReportSchema`. Amounts may be negative. */
export async function profitLoss(r: ReportRange): Promise<ProfitLossReport> {
  const [list, exchangeList, spent, damage] = await Promise.all([
    salesIn(r),
    exchangesIn(r),
    expensesInRange(r),
    writtenOff(r),
  ]);
  const sold = await salesOf(exchangeList);
  const salesAmount = list.reduce((s, x) => s + x.total - x.vatAmount, 0);
  const soldCost = list.reduce((s, x) => s + x.costTotal, 0);
  let replaced = 0;
  let replacedCount = 0;
  let returned = 0;
  let returnedCount = 0;
  let issuedCost = 0;
  let returnedCost = 0;
  for (const e of exchangeList) {
    if (e.issueLines.length > 0) replacedCount += 1;
    if (e.returnLines.length > 0) returnedCount += 1;
    replaced += e.issueSubtotal;
    const sale = sold.get(String(e.sale));
    for (const l of e.returnLines) {
      returned += returnWithoutVat(l.amount, sale);
      returnedCost += costValue(l.qty, l.unitCost);
    }
    for (const l of e.issueLines) issuedCost += costValue(l.qty, l.unitCost);
  }
  const netSales = salesAmount + replaced - returned;
  const cogs = soldCost + issuedCost - returnedCost;
  const gross = netSales - cogs;
  const net = gross - damage - spent.total;
  return {
    from: r.from,
    to: r.to,
    sales: { count: list.length, amount: fromPaisa(salesAmount) },
    replacements: { count: replacedCount, amount: fromPaisa(replaced) },
    returns: { count: returnedCount, amount: fromPaisa(returned) },
    netSales: fromPaisa(netSales),
    costOfGoods: {
      sold: fromPaisa(soldCost),
      issued: fromPaisa(issuedCost),
      returned: fromPaisa(returnedCost),
      amount: fromPaisa(cogs),
    },
    grossProfit: fromPaisa(gross),
    damageWrittenOff: fromPaisa(damage),
    expenses: spent.byCategory.map((c) => ({ id: c.id, name: c.name, amount: fromPaisa(c.amount) })),
    expensesTotal: fromPaisa(spent.total),
    netProfit: fromPaisa(net),
  };
}

// ── The counter day ─────────────────────────────────────────────────────────────────────────────

/**
 * The Daily report (owner, 2026-12-22), the same for every role: that day's sales, money received
 * by method (counter payments, later receipts, exchange top-ups; using customer credit is not money
 * in), exchanges, and cash refunds paid to customers. No costs.
 */
export async function daily(date: string): Promise<DailyReport> {
  const day = { from: date, to: date };
  const [list, exchangeList, inflow, refunds] = await Promise.all([
    salesIn(day),
    exchangesIn(day),
    Payment.aggregate<{ _id: PaymentMethod; n: number; amount: number }>([
      { $match: { status: ACTIVE, direction: 'IN', date, method: { $ne: 'CREDIT_BALANCE' } } },
      { $group: { _id: '$method', n: { $sum: 1 }, amount: { $sum: '$amount' } } },
      { $sort: { amount: -1, _id: 1 } },
    ]),
    Payment.aggregate<{ n: number; amount: number }>([
      {
        $match: {
          status: ACTIVE,
          direction: 'OUT',
          partyType: 'CUSTOMER',
          date,
          'allocations.docType': 'REFUND',
        },
      },
      { $group: { _id: null, n: { $sum: 1 }, amount: { $sum: '$amount' } } },
    ]),
  ]);
  const customers = await customersOf(list.map((s) => s.customer));
  return {
    date,
    sales: {
      rows: list.map((s) => ({
        id: String(s._id),
        saleNo: s.saleNo,
        customer: buyerOf(s, customers),
        vat: fromPaisa(s.vatAmount),
        total: fromPaisa(s.total),
        paid: fromPaisa(s.paidAmount),
      })),
      count: list.length,
      vat: fromPaisa(list.reduce((s, x) => s + x.vatAmount, 0)),
      total: fromPaisa(list.reduce((s, x) => s + x.total, 0)),
    },
    received: {
      byMethod: inflow.map((m) => ({
        method: PAYMENT_METHOD_LABELS[m._id],
        count: m.n,
        amount: fromPaisa(m.amount),
      })),
      total: fromPaisa(inflow.reduce((s, m) => s + m.amount, 0)),
    },
    exchanges: {
      count: exchangeList.length,
      difference: fromPaisa(exchangeList.reduce((s, e) => s + e.difference, 0)),
    },
    refunds: { count: refunds[0]?.n ?? 0, amount: fromPaisa(refunds[0]?.amount ?? 0) },
  };
}

export const REPORTS = {
  'profit-loss': profitLoss,
  sales,
  'sales-by-category': salesByCategory,
  purchases,
  stock,
  exchanges,
  damages,
  'customer-dues': customerDues,
  'supplier-dues': supplierDues,
  expenses,
} satisfies Record<InvReport, (r: ReportRange) => Promise<unknown>>;
