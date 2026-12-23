/**
 * The Inventory dashboard (FR-A8-02, app-flow.md §1.1): today's sales and purchases for everyone with
 * `reports.daily`; customer and supplier dues, low-stock items and this month's top products for Admin
 * and Manager (`reports.all`). Read only: every figure comes from the documents and the cached
 * balances, so it always matches the lists it links to. Voided documents never count.
 */
import { todayBizDate } from '@shared/dates';
import { can } from '@shared/permissions';
import { DASHBOARD_TOP, type DashboardView } from '@shared/schemas/dashboard';
import type { Role } from '@shared/enums';
import { fromMilli, fromPaisa } from '@shared/units';
import { Customer } from '../customers/customer.model';
import { OpeningBalance } from '../opening/opening.model';
import { Product } from '../products/product.model';
import { Purchase } from '../purchases/purchase.model';
import { Sale } from '../sales/sale.model';
import { Supplier } from '../suppliers/supplier.model';
import { Unit } from '../units/unit.model';

type Full = NonNullable<DashboardView['full']>;

async function dayTotals(
  model: typeof Sale | typeof Purchase,
  today: string,
): Promise<{ count: number; total: string }> {
  const [row] = await model.aggregate<{ n: number; total: number }>([
    { $match: { status: 'ACTIVE', date: today } },
    { $group: { _id: null, n: { $sum: 1 }, total: { $sum: '$total' } } },
  ]);
  return { count: row?.n ?? 0, total: fromPaisa(row?.total ?? 0) };
}

/** What parties owe (customers) or are owed (suppliers): positive cached balances only, advances left out. */
async function dues(model: typeof Customer | typeof Supplier) {
  type Party = { _id: unknown; code: string; name: string; balance: number };
  const [row] = await model.aggregate<{ sum: { total: number; n: number }[]; top: Party[] }>([
    { $match: { balance: { $gt: 0 } } },
    {
      $facet: {
        sum: [{ $group: { _id: null, total: { $sum: '$balance' }, n: { $sum: 1 } } }],
        top: [
          { $sort: { balance: -1, code: 1 } },
          { $limit: DASHBOARD_TOP },
          { $project: { code: 1, name: 1, balance: 1 } },
        ],
      },
    },
  ]);
  const sum = row?.sum[0];
  return {
    total: fromPaisa(sum?.total ?? 0),
    n: sum?.n ?? 0,
    top: (row?.top ?? []).map((p) => ({
      id: String(p._id),
      code: p.code,
      name: p.name,
      balance: fromPaisa(p.balance),
    })),
  };
}

async function unitNames(ids: readonly unknown[]): Promise<Map<string, string>> {
  const units = await Unit.find({ _id: { $in: ids } }, { shortName: 1 }).lean();
  return new Map(units.map((u) => [String(u._id), u.shortName]));
}

/** Active products at or below their minimum (as the Low stock page), the emptiest first. */
async function lowStock(): Promise<Full['lowStock']> {
  const filter = {
    isActive: true,
    $expr: { $and: [{ $gt: ['$minStock', 0] }, { $lte: ['$stockQty', '$minStock'] }] },
  };
  const [n, rows] = await Promise.all([
    Product.countDocuments(filter),
    Product.find(filter, { code: 1, name: 1, unit: 1, stockQty: 1, minStock: 1 })
      .sort({ stockQty: 1, code: 1 })
      .limit(DASHBOARD_TOP)
      .lean(),
  ]);
  const units = await unitNames(rows.map((p) => p.unit));
  return {
    count: n,
    items: rows.map((p) => ({
      id: String(p._id),
      code: p.code,
      name: p.name,
      unit: units.get(String(p.unit)) ?? '',
      stockQty: fromMilli(p.stockQty),
      minStock: fromMilli(p.minStock),
    })),
  };
}

/**
 * This month's best sellers by net amount (owner, 2026-12-22): each line's total less the part
 * returned on an exchange, from the 1st to today.
 */
async function topProducts(today: string): Promise<Full['topProducts']> {
  const from = `${today.slice(0, 7)}-01`;
  const rows = await Sale.aggregate<{ _id: unknown; amount: number; qty: number }>([
    { $match: { status: 'ACTIVE', date: { $gte: from, $lte: today } } },
    { $unwind: '$items' },
    {
      $project: {
        product: '$items.product',
        qty: { $subtract: ['$items.qty', '$items.returnedQty'] },
        amount: {
          $divide: [
            { $multiply: ['$items.lineTotal', { $subtract: ['$items.qty', '$items.returnedQty'] }] },
            '$items.qty',
          ],
        },
      },
    },
    { $group: { _id: '$product', amount: { $sum: '$amount' }, qty: { $sum: '$qty' } } },
    { $match: { qty: { $gt: 0 } } },
    { $sort: { amount: -1, _id: 1 } },
    { $limit: DASHBOARD_TOP },
  ]);
  const products = await Product.find(
    { _id: { $in: rows.map((r) => r._id) } },
    { code: 1, name: 1, unit: 1 },
  ).lean();
  const units = await unitNames(products.map((p) => p.unit));
  return {
    from,
    items: rows.map((r) => {
      const p = products.find((x) => String(x._id) === String(r._id));
      return {
        id: String(r._id),
        code: p?.code ?? '?',
        name: p?.name ?? '?',
        unit: p ? (units.get(String(p.unit)) ?? '') : '',
        qty: fromMilli(r.qty),
        amount: fromPaisa(Math.round(r.amount)),
      };
    }),
  };
}

async function full(today: string): Promise<Full> {
  const [opening, customers, suppliers, low, top] = await Promise.all([
    OpeningBalance.findById('singleton', { status: 1 }).lean(),
    dues(Customer),
    dues(Supplier),
    lowStock(),
    topProducts(today),
  ]);
  return {
    openingLocked: opening?.status === 'LOCKED',
    customerDues: { total: customers.total, customers: customers.n, top: customers.top },
    supplierDues: { total: suppliers.total, suppliers: suppliers.n, top: suppliers.top },
    lowStock: low,
    topProducts: top,
  };
}

export async function summary(role: Role, now: Date = new Date()): Promise<DashboardView> {
  const today = todayBizDate(now);
  const [sales, purchases, rest] = await Promise.all([
    dayTotals(Sale, today),
    dayTotals(Purchase, today),
    can(role, 'reports.all') ? full(today) : Promise.resolve(null),
  ]);
  return { date: today, today: { sales, purchases }, full: rest };
}
