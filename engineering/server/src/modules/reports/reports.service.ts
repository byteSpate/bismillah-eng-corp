/**
 * Engineering reports (prd.md FR-B7-03, FR-B8-05; trd.md §6.4, §5.3). Read only, over a date range:
 * party dues from the ledger, expenses, the stock cost of challans, stock from its history, and
 * profit and loss (owner, 2026-12-21). Voided documents never count; a void's ledger reversal does.
 */
import type mongoose from 'mongoose';
import { costValue } from '@shared/calc';
import { PAYMENT_METHOD_LABELS, type PartyType } from '@shared/enums';
import type {
  ChallanCostReport,
  ExpensesReport,
  PartyDuesReport,
  ProfitLossReport,
  ReportRange,
  StockReport,
} from '@shared/schemas/reports';
import { fromCost, fromMilli, fromPaisa } from '@shared/units';
import { Bill } from '../bills/bill.model';
import { Challan } from '../challans/challan.model';
import { CustomerOrder } from '../customer-orders/customer-order.model';
import { Customer } from '../customers/customer.model';
import { EngInvoice } from '../eng-invoices/eng-invoice.model';
import { Expense, ExpenseCategory } from '../expenses/expense.model';
import { LedgerEntry } from '../ledger/ledger-entry.model';
import { Product } from '../products/product.model';
import { StockMovement } from '../stock/stock-movement.model';
import { Supplier } from '../suppliers/supplier.model';
import { Unit } from '../units/unit.model';
import { VendorOrder } from '../vendor-orders/vendor-order.model';

type Id = mongoose.Types.ObjectId;
const inRange = (r: ReportRange) => ({ $gte: r.from, $lte: r.to });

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

export const receivables = (r: ReportRange): Promise<PartyDuesReport> => partyDues('CUSTOMER', r);
export const payables = (r: ReportRange): Promise<PartyDuesReport> => partyDues('SUPPLIER', r);

/** Active expenses dated in the range, with their totals by category (paisa), largest first. */
async function expensesIn(r: ReportRange) {
  const [list, categories] = await Promise.all([
    Expense.find({ status: 'ACTIVE', date: inRange(r) })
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
  const { list, nameOf, byCategory, total } = await expensesIn(r);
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

/** Active challans dated in the range and their stock cost in paisa (the cost kept on each line). */
async function challansIn(r: ReportRange) {
  const list = await Challan.find({ status: 'ACTIVE', date: inRange(r) })
    .sort({ date: 1, challanNo: 1 })
    .lean();
  return list.map((c) => ({ ...c, cost: c.lines.reduce((s, l) => s + costValue(l.qty, l.unitCost), 0) }));
}

export async function challanCost(r: ReportRange): Promise<ChallanCostReport> {
  const list = await challansIn(r);
  const [customers, orders, invoices] = await Promise.all([
    Customer.find({ _id: { $in: list.map((c) => c.customer) } }, { code: 1, name: 1 }).lean(),
    CustomerOrder.find({ _id: { $in: list.map((c) => c.order) } }, { orderNo: 1 }).lean(),
    EngInvoice.find(
      { _id: { $in: list.flatMap((c) => (c.invoice ? [c.invoice] : [])) } },
      { invoiceNo: 1 },
    ).lean(),
  ]);
  const customerById = new Map(customers.map((c) => [String(c._id), c]));
  const orderNoById = new Map(orders.map((o) => [String(o._id), o.orderNo]));
  const invoiceNoById = new Map(invoices.map((i) => [String(i._id), i.invoiceNo]));
  return {
    from: r.from,
    to: r.to,
    rows: list.map((c) => {
      const customer = customerById.get(String(c.customer));
      return {
        id: String(c._id),
        challanNo: c.challanNo,
        date: c.date,
        customer: { id: String(c.customer), code: customer?.code ?? '?', name: customer?.name ?? 'Unknown' },
        order: { id: String(c.order), orderNo: orderNoById.get(String(c.order)) ?? '?' },
        invoiceNo: c.invoice ? (invoiceNoById.get(String(c.invoice)) ?? null) : null,
        cost: fromPaisa(c.cost),
      };
    }),
    total: fromPaisa(list.reduce((s, c) => s + c.cost, 0)),
  };
}

export async function stock(r: ReportRange): Promise<StockReport> {
  const inside = { $gte: ['$date', r.from] };
  const sums = await StockMovement.aggregate<{ _id: Id; opening: number; in: number; out: number }>([
    { $match: { date: { $lte: r.to } } },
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
  const units = await Unit.find({ _id: { $in: products.map((p) => p.unit) } }, { shortName: 1 }).lean();
  const unitById = new Map(units.map((u) => [String(u._id), u.shortName]));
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
          unit: unitById.get(String(p.unit)) ?? '',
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

/**
 * Bill lines that didn't go into stock (owner, 2026-12-21): every line of an active bill dated in
 * the range, except one billed against a PO goods line with a product. That goods reaches profit
 * and loss later, as challan cost. Line amounts are without VAT.
 */
async function billCost(r: ReportRange): Promise<{ lines: number; amount: number }> {
  const bills = await Bill.find({ status: 'ACTIVE', date: inRange(r) }, { vendorOrder: 1, lines: 1 }).lean();
  const pos = await VendorOrder.find(
    { _id: { $in: bills.flatMap((b) => (b.vendorOrder ? [b.vendorOrder] : [])) } },
    { lines: 1 },
  ).lean();
  const stockLines = new Set(
    pos.flatMap((po) =>
      po.lines.filter((l) => l.lineType === 'GOODS' && l.product).map((l) => String(l._id)),
    ),
  );
  let lines = 0;
  let amount = 0;
  for (const b of bills) {
    for (const l of b.lines) {
      if (l.vendorOrderLineId && stockLines.has(String(l.vendorOrderLineId))) continue;
      lines += 1;
      amount += l.amount;
    }
  }
  return { lines, amount };
}

/** Revenue (invoices without VAT) − challan goods at cost − non-stock bill lines − expenses. */
export async function profitLoss(r: ReportRange): Promise<ProfitLossReport> {
  const [invoices, challans, bills, spent] = await Promise.all([
    EngInvoice.find({ status: 'ACTIVE', date: inRange(r) }, { total: 1, vatAmount: 1 }).lean(),
    challansIn(r),
    billCost(r),
    expensesIn(r),
  ]);
  const revenue = invoices.reduce((s, i) => s + i.total - i.vatAmount, 0);
  const goods = challans.reduce((s, c) => s + c.cost, 0);
  const gross = revenue - goods - bills.amount;
  return {
    from: r.from,
    to: r.to,
    revenue: { invoices: invoices.length, amount: fromPaisa(revenue) },
    challanCost: { challans: challans.length, amount: fromPaisa(goods) },
    billCost: { lines: bills.lines, amount: fromPaisa(bills.amount) },
    grossProfit: fromPaisa(gross),
    expenses: spent.byCategory.map((c) => ({ id: c.id, name: c.name, amount: fromPaisa(c.amount) })),
    expensesTotal: fromPaisa(spent.total),
    netProfit: fromPaisa(gross - spent.total),
  };
}

export const REPORTS = {
  receivables,
  payables,
  expenses,
  'profit-loss': profitLoss,
  'challan-cost': challanCost,
  stock,
} as const;
