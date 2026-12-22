import ExcelJS from 'exceljs';
import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { costValue } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import { dashboardViewSchema } from '@shared/schemas/dashboard';
import {
  dailyReportSchema,
  damagesReportSchema,
  exchangesReportSchema,
  expensesReportSchema,
  partyDuesReportSchema,
  profitLossReportSchema,
  purchasesReportSchema,
  salesByCategoryReportSchema,
  salesReportSchema,
  stockReportSchema,
  type ProfitLossReport,
} from '@shared/schemas/reports';
import { fromMilli, fromPaisa, toPaisa } from '@shared/units';
import { Customer } from '../src/modules/customers/customer.model';
import { Expense } from '../src/modules/expenses/expense.model';
import { Product } from '../src/modules/products/product.model';
import { Sale } from '../src/modules/sales/sale.model';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { CSRF, loginAs, useTestDb } from './helpers';

/**
 * Inventory M6 gate (plan.md: "each app's report totals reconcile with its seeded scenario"; NFR-5).
 * A month of showroom trading is seeded through the API, then every report is checked against
 * something it doesn't compute itself:
 * - Customer and supplier dues: each party's closing today is its cached balance, the totals are
 *   the dashboard's, and the two halves of the range chain.
 * - Stock: each product's closing today is its stock, the value is stock × average cost, and the halves chain.
 * - Sales, purchases, exchanges, damage, expenses: the active documents in the range; voids never count.
 * - Profit and loss: the owner's rule on hand-worked figures; sales by category adds up to its net
 *   sales; the two halves add up to the whole.
 * - Daily: one day's sales and money in.
 * - Excel: each file's total row is the view's total.
 * NFR-5 (reports and Excel on ≤ 20k rows in < 10 s) is timed on 20,000 sales.
 */
useTestDb();

const shift = (date: string, days: number): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const TODAY = todayBizDate();
/** Last month: every day of it is in the past. */
const MONTH = shift(`${TODAY.slice(0, 7)}-01`, -1).slice(0, 7);
const day = (n: number): string => `${MONTH}-${String(n).padStart(2, '0')}`;
const OPENING = shift(day(1), -1);
const WHOLE = { from: day(1), to: TODAY };
const FIRST = { from: day(1), to: day(15) };
const SECOND = { from: day(16), to: TODAY };
const q = (r: { from: string; to: string }) => `from=${r.from}&to=${r.to}`;

let keySeq = 0;
const key = () => `m6i-${String(++keySeq).padStart(5, '0')}`;
async function post(agent: TestAgent, path: string, body: object, status = 201) {
  const res = await agent.post(path).set(CSRF).set('Idempotency-Key', key()).send(body);
  expect(res.status, `${path} ${JSON.stringify(res.body.error ?? null)}`).toBe(status);
  return res;
}
const idOf = (res: { body: { data: { id: string } } }): string => res.body.data.id;
const sum = (values: readonly string[]): string => fromPaisa(values.reduce((s, v) => s + toPaisa(v), 0));

async function download(agent: TestAgent, path: string): Promise<Buffer> {
  const res = await agent
    .get(path)
    .buffer(true)
    .parse((stream, done) => {
      const chunks: Buffer[] = [];
      stream.on('data', (c: Buffer) => chunks.push(c));
      stream.on('end', () => {
        done(null, Buffer.concat(chunks));
      });
    });
  expect(res.status, path).toBe(200);
  const body: unknown = res.body;
  if (!Buffer.isBuffer(body)) throw new Error(`${path}: no file`);
  return body;
}
/** The last row of a report's Excel sheet, as cell values by header. */
async function lastRow(agent: TestAgent, path: string, sheet: string): Promise<Record<string, unknown>> {
  const file = await download(agent, path);
  const copy = new ArrayBuffer(file.byteLength);
  new Uint8Array(copy).set(file);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(copy);
  const ws = wb.getWorksheet(sheet);
  if (!ws) throw new Error(`no sheet ${sheet}`);
  const out: Record<string, unknown> = {};
  ws.getRow(1).eachCell((cell, col) => {
    out[cell.text] = ws.getRow(ws.rowCount).getCell(col).value;
  });
  return out;
}

/**
 * Last month, after an opening the day before it (Karim owes 2,000; we owe Lamp Traders 3,000;
 * 10 lamps at 60 and 5 fans at 500 in stock):
 * - day 2: 10 more lamps bought from Lamp Traders at 60 on credit (600);
 * - day 3: Karim buys 3 lamps at 100 and a fan at 1,000 on credit, VAT 10% (1,430; cost 680);
 * - day 5: a walk-in pays cash for 2 lamps (200; cost 120); day 8: a walk-in fan sale, voided;
 * - day 10: Karim pays 1,000 against the sale; day 12: we pay Lamp Traders 500;
 * - day 17: Karim swaps a lamp (110 back, 100 without VAT; cost 60) for a fan at 800 + 10% (880),
 *   paying the 770; day 20: a receipt of 150 from Karim, voided;
 * - day 21: a lamp breaks; it is written off today (cost 60);
 * - expenses: rent 1,000 (day 11), transport 300 (day 22), transport 50 voided (day 23).
 */
async function seed(admin: TestAgent) {
  const category = await admin.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const piece = await admin
    .post('/api/units')
    .set(CSRF)
    .send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const product = async (code: string, name: string, shop: string) =>
    idOf(
      await admin.post('/api/products').set(CSRF).send({
        code,
        name,
        categoryId: category.body.data.id,
        unitId: piece.body.data.id,
        buyPrice: '50',
        shopPrice: shop,
        wholesalePrice: shop,
        minStock: '0',
      }),
    );
  const lamp = await product('LMP-1', 'LED lamp', '100');
  const fan = await product('FAN-1', 'Ceiling fan', '1000');
  const karim = idOf(
    await admin
      .post('/api/customers')
      .set(CSRF)
      .send({ name: 'Karim Electric', type: 'RETAIL', phone: '01812345678', openingDue: '2000' }),
  );
  const traders = idOf(
    await admin.post('/api/suppliers').set(CSRF).send({ name: 'Lamp Traders', openingPayable: '3000' }),
  );
  expect((await admin.put('/api/opening').set(CSRF).send({ asOfDate: OPENING })).status).toBe(200);
  expect(
    (
      await admin
        .put('/api/opening/stock-lines')
        .set(CSRF)
        .send({
          lines: [
            { productId: lamp, qty: '10', unitCost: '60' },
            { productId: fan, qty: '5', unitCost: '500' },
          ],
        })
    ).status,
  ).toBe(200);
  expect((await admin.post('/api/opening/lock').set(CSRF)).status).toBe(200);

  await post(admin, '/api/purchases', {
    supplierId: traders,
    date: day(2),
    items: [{ productId: lamp, qty: '10', unitCost: '60' }],
    receiveNow: true,
  });
  const sale = await post(admin, '/api/sales', {
    date: day(3),
    customerId: karim,
    items: [
      { productId: lamp, qty: '3', unitPrice: '100' },
      { productId: fan, qty: '1', unitPrice: '1000' },
    ],
    vatRate: '10',
    payments: [],
  });
  const walkIn = (date: string, productId: string, qty: string, price: string) =>
    post(admin, '/api/sales', {
      date,
      customerId: null,
      items: [{ productId, qty, unitPrice: price }],
      vatRate: '0',
      payments: [{ method: 'CASH', amount: String(Number(qty) * Number(price)) }],
    });
  await walkIn(day(5), lamp, '2', '100');
  const wrong = await walkIn(day(8), fan, '1', '1000');
  expect(
    (
      await admin
        .post(`/api/sales/${idOf(wrong)}/void`)
        .set(CSRF)
        .send({ reason: 'Rang up twice' })
    ).status,
  ).toBe(200);

  await post(admin, '/api/payments', {
    direction: 'IN',
    customerId: karim,
    date: day(10),
    method: 'CASH',
    amount: '1000',
    allocations: [{ docType: 'SALE', docId: idOf(sale), amount: '1000' }],
  });
  await post(admin, '/api/payments', {
    direction: 'OUT',
    supplierId: traders,
    date: day(12),
    method: 'BANK',
    amount: '500',
    allocations: [],
  });
  const returnable = (await admin.get('/api/exchanges/returnable').query({ q: sale.body.data.saleNo })).body
    .data[0].lines;
  const lampLine = returnable.find((l: { product: { id: string } }) => l.product.id === lamp).saleItemId;
  await post(admin, '/api/exchanges', {
    saleId: idOf(sale),
    date: day(17),
    returnLines: [{ saleItemId: lampLine, qty: '1', condition: 'GOOD' }],
    issueLines: [{ productId: fan, qty: '1', unitPrice: '800' }],
    settlement: 'CUSTOMER_PAYS',
    payments: [{ method: 'CASH', amount: '770' }],
  });
  const stray = await post(admin, '/api/payments', {
    direction: 'IN',
    customerId: karim,
    date: day(20),
    method: 'CASH',
    amount: '150',
    allocations: [],
  });
  expect(
    (
      await admin
        .post(`/api/payments/${idOf(stray)}/void`)
        .set(CSRF)
        .send({ reason: 'Wrong customer' })
    ).status,
  ).toBe(200);
  const damage = await post(admin, '/api/damages', {
    date: day(21),
    productId: lamp,
    qty: '1',
    type: 'BROKEN',
    reason: 'Dropped',
  });
  expect(
    (
      await admin
        .post(`/api/damages/${idOf(damage)}/write-off`)
        .set(CSRF)
        .send({ reason: 'Glass broken' })
    ).status,
  ).toBe(200);

  const category2 = async (name: string) =>
    idOf(await admin.post('/api/expense-categories').set(CSRF).send({ name }));
  const rent = await category2('Rent');
  const transport = await category2('Transport');
  const expense = (date: string, categoryId: string, amount: string) =>
    post(admin, '/api/expenses', { date, categoryId, amount, method: 'CASH', note: 'Month' });
  await expense(day(11), rent, '1000');
  await expense(day(22), transport, '300');
  const voided = await expense(day(23), transport, '50');
  expect(
    (
      await admin
        .post(`/api/expenses/${idOf(voided)}/void`)
        .set(CSRF)
        .send({ reason: 'Entered twice' })
    ).status,
  ).toBe(200);
}

describe('M6 Inventory gate', () => {
  it('FR-A8-03 every Inventory report reconciles with a seeded month', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    await seed(admin);
    const get = async <T>(
      name: string,
      range: { from: string; to: string },
      schema: z.ZodType<T>,
    ): Promise<T> => {
      const res = await admin.get(`/api/reports/${name}?${q(range)}`);
      expect(res.status, `${name} ${JSON.stringify(res.body.error ?? null)}`).toBe(200);
      return schema.parse(res.body.data);
    };
    const xlsx = (name: string, sheet: string) =>
      lastRow(admin, `/api/reports/${name}/export?${q(WHOLE)}&format=xlsx`, sheet);

    // Dues: closing today = cached balance; totals = the dashboard; the halves chain
    const dashboard = dashboardViewSchema.parse((await admin.get('/api/dashboard')).body.data);
    const customers = await Customer.find({}, { balance: 1 }).lean();
    const suppliers = await Supplier.find({}, { balance: 1 }).lean();
    const sides = [
      {
        name: 'customer-dues',
        sheet: 'Customer dues',
        balances: customers,
        dashboard: dashboard.full?.customerDues.total,
      },
      {
        name: 'supplier-dues',
        sheet: 'Supplier dues',
        balances: suppliers,
        dashboard: dashboard.full?.supplierDues.total,
      },
    ];
    for (const side of sides) {
      const whole = await get(side.name, WHOLE, partyDuesReportSchema);
      const first = await get(side.name, FIRST, partyDuesReportSchema);
      const second = await get(side.name, SECOND, partyDuesReportSchema);
      const balanceOf = new Map(side.balances.map((p) => [String(p._id), fromPaisa(p.balance)]));
      for (const row of whole.rows)
        expect(row.closing, `${side.name} ${row.name}`).toBe(balanceOf.get(row.id));
      expect(whole.totals.closing).toBe(side.dashboard);
      expect(first.totals.closing).toBe(second.totals.opening);
      expect(whole.totals.opening).toBe(first.totals.opening);
      expect(sum([first.totals.charged, second.totals.charged])).toBe(whole.totals.charged);
      expect(sum([first.totals.paid, second.totals.paid])).toBe(whole.totals.paid);
      expect((await xlsx(side.name, side.sheet)).Closing).toBe(Number(whole.totals.closing));
    }
    // Hand-worked: Karim 2,000 + 1,430 − 1,000 + 770 − 770 (the voided 150 nets out); Lamp Traders 3,000 + 600 − 500
    expect(dashboard.full?.customerDues.total).toBe('2430.00');
    expect(dashboard.full?.supplierDues.total).toBe('3100.00');
    expect((await get('customer-dues', WHOLE, partyDuesReportSchema)).totals).toEqual({
      opening: '2000.00',
      charged: '2200.00',
      paid: '1770.00',
      closing: '2430.00',
    });

    // Stock: closing today = stock; value = stock × average cost; the halves chain
    const stock = await get('stock', WHOLE, stockReportSchema);
    const stockFirst = await get('stock', FIRST, stockReportSchema);
    const stockSecond = await get('stock', SECOND, stockReportSchema);
    const products = await Product.find({}, { stockQty: 1, avgCost: 1 }).lean();
    let value = 0;
    for (const p of products) {
      const row = stock.rows.find((r) => r.id === String(p._id));
      expect(row?.closing).toBe(fromMilli(p.stockQty));
      value += costValue(p.stockQty, p.avgCost);
      const a = stockFirst.rows.find((r) => r.id === String(p._id));
      const b = stockSecond.rows.find((r) => r.id === String(p._id));
      expect(a?.closing).toBe(b?.opening);
      expect(row?.opening).toBe(a?.opening);
    }
    expect(stock.totalValue).toBe(fromPaisa(value));
    // Lamps 10 + 10 − 3 − 2 + 1 back − 1 broken = 15 at 60; fans 5 − 1 − 1 = 3 at 500
    expect(stock.totalValue).toBe('2400.00');
    expect((await xlsx('stock', 'Stock')).Value).toBe(Number(stock.totalValue));

    // Sales: the active sales in the range
    const sales = await get('sales', WHOLE, salesReportSchema);
    const active = await Sale.find({ status: 'ACTIVE', date: { $gte: WHOLE.from, $lte: WHOLE.to } }).lean();
    expect(sales.rows.map((r) => r.saleNo).sort()).toEqual(active.map((s) => s.saleNo).sort());
    expect(sales.totals).toEqual({
      count: 2,
      net: '1500.00',
      vat: '130.00',
      total: '1630.00',
      paid: '1200.00',
    });
    expect((await xlsx('sales', 'Sales')).Total).toBe(1630);
    // Purchases, exchanges, damage
    expect((await get('purchases', WHOLE, purchasesReportSchema)).totals).toMatchObject({
      count: 1,
      total: '600.00',
    });
    expect((await xlsx('purchases', 'Purchases')).Total).toBe(600);
    expect((await get('exchanges', WHOLE, exchangesReportSchema)).totals).toEqual({
      count: 1,
      returned: '110.00',
      issued: '880.00',
      difference: '770.00',
    });
    expect((await get('damages', WHOLE, damagesReportSchema)).totals).toEqual({ count: 1, value: '60.00' });
    // Expenses: the expense list; the voided one never counts
    const expenses = await get('expenses', WHOLE, expensesReportSchema);
    const listed = await Expense.find({
      status: 'ACTIVE',
      date: { $gte: WHOLE.from, $lte: WHOLE.to },
    }).lean();
    expect(expenses.total).toBe(fromPaisa(listed.reduce((s, e) => s + e.amount, 0)));
    expect(expenses.total).toBe('1300.00');
    expect((await xlsx('expenses', 'By category')).Amount).toBe(1300);

    // Profit and loss: the owner's rule on hand-worked figures; the halves add up to the whole
    const pl = await get('profit-loss', WHOLE, profitLossReportSchema);
    expect(pl).toMatchObject({
      netSales: '2200.00', // 1,500 + 800 − 100
      costOfGoods: { sold: '800.00', issued: '500.00', returned: '60.00', amount: '1240.00' },
      grossProfit: '960.00',
      damageWrittenOff: '60.00',
      expensesTotal: '1300.00',
      netProfit: '-400.00',
    });
    const figures = (r: ProfitLossReport) => [
      r.netSales,
      r.costOfGoods.amount,
      r.damageWrittenOff,
      r.expensesTotal,
      r.netProfit,
    ];
    const first = figures(await get('profit-loss', FIRST, profitLossReportSchema));
    const second = figures(await get('profit-loss', SECOND, profitLossReportSchema));
    expect(first.map((v, i) => sum([v, second[i] ?? '0']))).toEqual(figures(pl));
    expect((await get('sales-by-category', WHOLE, salesByCategoryReportSchema)).total).toBe(pl.netSales);
    expect((await xlsx('profit-loss', 'Profit and loss')).Amount).toBe(-400);

    // Daily: the credit sale's day, and the exchange's day (its 770 is money in)
    const daily = async (date: string) =>
      dailyReportSchema.parse((await admin.get('/api/reports/daily').query({ date })).body.data);
    expect((await daily(day(3))).sales).toMatchObject({ count: 1, total: '1430.00' });
    expect((await daily(day(17))).received.total).toBe('770.00');
    expect((await daily(day(20))).received.total).toBe('0.00');
  });

  it('NFR-5 a report and its Excel on 20,000 rows each take under 10 s', { timeout: 120_000 }, async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const ROWS = 20_000;
    await Sale.insertMany(
      Array.from({ length: ROWS }, (_, i) => ({
        saleNo: `SAL-NFR-${String(i).padStart(6, '0')}`,
        date: day((i % 28) + 1),
        customer: null,
        walkIn: { name: null, phone: null },
        priceTier: 'SHOP',
        items: [],
        subtotal: 100 + (i % 500),
        discount: 0,
        vatRate: 0,
        vatAmount: 0,
        extraCharges: 0,
        total: 100 + (i % 500),
        costTotal: 50,
        paidAmount: 100 + (i % 500),
        paymentStatus: 'PAID',
        status: 'ACTIVE',
      })),
    );
    const range = `from=${day(1)}&to=${day(28)}`;

    let started = performance.now();
    const view = await admin.get(`/api/reports/sales?${range}`);
    const viewMs = performance.now() - started;
    expect(view.status).toBe(200);
    expect(salesReportSchema.parse(view.body.data).rows).toHaveLength(ROWS);
    expect(viewMs).toBeLessThan(10_000);

    started = performance.now();
    const file = await download(admin, `/api/reports/sales/export?${range}&format=xlsx`);
    const fileMs = performance.now() - started;
    expect(file.byteLength).toBeGreaterThan(0);
    expect(fileMs).toBeLessThan(10_000);
  });
});
