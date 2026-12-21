import ExcelJS from 'exceljs';
import type TestAgent from 'supertest/lib/agent';
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { costValue } from '@shared/calc';
import { todayBizDate } from '@shared/dates';
import { dashboardViewSchema } from '@shared/schemas/dashboard';
import { runViewSchema } from '@shared/schemas/payroll';
import {
  challanCostReportSchema,
  expensesReportSchema,
  partyDuesReportSchema,
  profitLossReportSchema,
  stockReportSchema,
  type ProfitLossReport,
} from '@shared/schemas/reports';
import { fromPaisa, toMilli, toPaisa } from '@shared/units';
import { Customer } from '../src/modules/customers/customer.model';
import { Expense, ExpenseCategory } from '../src/modules/expenses/expense.model';
import { ensureLeaveTypes } from '../src/modules/leave/leave.model';
import { Product } from '../src/modules/products/product.model';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { CSRF, loginAs, useTestDb } from './helpers';

/**
 * M6 gate (plan.md: "each app's report totals reconcile with its seeded scenario"; NFR-5). A month
 * of Engineering work is seeded through the API, then every report is checked against something it
 * doesn't compute itself:
 * - Receivables and payables: each party's closing balance today is its cached balance, the totals
 *   are the dashboard's, and two halves of the range chain (the first's closing is the second's opening).
 * - Stock: each product's closing today is its stock, the value is stock × average cost, and the halves chain.
 * - Expenses and revenue: the expense list and the invoice list for the range; voided ones never count.
 * - Profit and loss: the owner's rule on hand-worked figures, and the two halves add up to the whole.
 * - Excel: each file's total row is the view's total.
 * NFR-5 (reports and Excel on ≤ 20k rows in < 10 s) is timed on 20,000 expenses.
 */
useTestDb();
beforeEach(async () => {
  await ensureLeaveTypes();
});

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
const key = () => `m6g-${String(++keySeq).padStart(5, '0')}`;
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
 * Last month, after an opening the day before it (Akij owes 2,000; we owe Switch Depot 3,000;
 * 10 switches at 100 and 20 lamps at 50):
 * - Akij: challan day 3 (2 switches, 5 lamps; cost 450), invoiced day 4 at 1,000 + 15% VAT = 1,150,
 *   pays 1,000 on day 10; a payment of 150 on day 20 is voided.
 * - BSRM: challan day 5 (3 switches; cost 300), invoiced day 6 at 900 and voided, invoiced again day 17.
 * - Switch Depot: PO day 2 for 5 switches at 120 (stock), 10 cft sand at 60 (no product) and crane hire
 *   1,000 (service). Billed day 8 (switches and sand, 1,200) and day 19 (crane, 1,000); the switches
 *   received day 8; we pay 500 on day 12.
 * - Crane Co: a bill with no PO, day 21, scaffold hire 700.
 * - Expenses: fuel 300 (day 11), rent 1,000 (day 22), fuel 50 voided; and the month's payroll, paid today.
 */
async function seed(admin: TestAgent) {
  const category = await admin.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const piece = await admin
    .post('/api/units')
    .set(CSRF)
    .send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const product = async (code: string, name: string) =>
    idOf(
      await admin.post('/api/products').set(CSRF).send({
        categoryId: category.body.data.id,
        unitId: piece.body.data.id,
        minStock: '0',
        code,
        name,
      }),
    );
  const sw = await product('SW-1', 'Switch');
  const lamp = await product('LMP-1', 'Lamp');
  const customer = async (name: string, openingDue?: string) =>
    idOf(await admin.post('/api/customers').set(CSRF).send({ name, type: 'CORPORATE', openingDue }));
  const akij = await customer('Akij Steel Ltd', '2000');
  const bsrm = await customer('BSRM');
  const depot = idOf(
    await admin.post('/api/suppliers').set(CSRF).send({ name: 'Switch Depot', openingPayable: '3000' }),
  );
  const crane = idOf(
    await admin.post('/api/suppliers').set(CSRF).send({ name: 'Crane Co', isSubcontractor: true }),
  );
  await admin.put('/api/opening').set(CSRF).send({ asOfDate: OPENING });
  await admin
    .put('/api/opening/stock-lines')
    .set(CSRF)
    .send({
      lines: [
        { productId: sw, qty: '10', unitCost: '100' },
        { productId: lamp, qty: '20', unitCost: '50' },
      ],
    });
  expect((await admin.post('/api/opening/lock').set(CSRF)).status).toBe(200);

  // Akij
  const ak = await post(admin, '/api/customer-orders', {
    kind: 'PO',
    customerPoNo: 'AK-1',
    poDate: day(1),
    customerId: akij,
    title: 'Plant lighting',
    lines: [
      { lineType: 'GOODS', productId: sw, qty: '4', rate: '300' },
      { lineType: 'GOODS', productId: lamp, qty: '5', rate: '80' },
    ],
  });
  const akChallan = idOf(
    await post(admin, '/api/challans', {
      orderId: idOf(ak),
      date: day(3),
      lines: [
        { orderLineId: String(ak.body.data.lines[0].id), qty: '2' },
        { orderLineId: String(ak.body.data.lines[1].id), qty: '5' },
      ],
    }),
  );
  const akInvoice = idOf(
    await post(admin, '/api/eng-invoices', {
      orderId: idOf(ak),
      date: day(4),
      challanIds: [akChallan],
      serviceLines: [],
      discount: '0',
      vatRate: '15',
    }),
  );
  const pay = (amount: string, date: string) =>
    post(admin, '/api/payments', {
      direction: 'IN',
      customerId: akij,
      date,
      method: 'BANK',
      amount,
      allocations: [{ docType: 'ENG_INVOICE', docId: akInvoice, amount }],
    });
  await pay('1000', day(10));
  const bounced = idOf(await pay('150', day(20)));
  expect(
    (await admin.post(`/api/payments/${bounced}/void`).set(CSRF).send({ reason: 'Bounced' })).status,
  ).toBe(200);

  // BSRM
  const bs = await post(admin, '/api/customer-orders', {
    kind: 'PO',
    customerPoNo: 'BS-1',
    poDate: day(1),
    customerId: bsrm,
    title: 'Switch room',
    lines: [{ lineType: 'GOODS', productId: sw, qty: '3', rate: '300' }],
  });
  const bsChallan = idOf(
    await post(admin, '/api/challans', {
      orderId: idOf(bs),
      date: day(5),
      lines: [{ orderLineId: String(bs.body.data.lines[0].id), qty: '3' }],
    }),
  );
  const bsInvoice = (date: string) =>
    post(admin, '/api/eng-invoices', {
      orderId: idOf(bs),
      date,
      challanIds: [bsChallan],
      serviceLines: [],
      discount: '0',
      vatRate: '0',
    });
  const wrongInvoice = idOf(await bsInvoice(day(6)));
  const voided = await admin
    .post(`/api/eng-invoices/${wrongInvoice}/void`)
    .set(CSRF)
    .send({ reason: 'Wrong rate' });
  expect(voided.status).toBe(200);
  await bsInvoice(day(17));

  // Switch Depot and Crane Co
  const po = await post(admin, '/api/vendor-orders', {
    supplierId: depot,
    date: day(2),
    lines: [
      { lineType: 'GOODS', productId: sw, qty: '5', rate: '120' },
      { lineType: 'GOODS', description: 'Sand', unitLabel: 'cft', qty: '10', rate: '60' },
      { lineType: 'SERVICE', description: 'Crane hire', unitLabel: 'job', qty: '1', rate: '1000' },
    ],
  });
  const poId = idOf(po);
  const poLine = (i: number) => String(po.body.data.lines[i].id);
  expect((await admin.post(`/api/vendor-orders/${poId}/issue`).set(CSRF).send({})).status).toBe(200);
  const firstBill = idOf(
    await post(admin, '/api/bills', {
      supplierId: depot,
      vendorOrderId: poId,
      date: day(8),
      lines: [
        { vendorOrderLineId: poLine(0), description: 'Switch', qty: '5', rate: '120' },
        { vendorOrderLineId: poLine(1), description: 'Sand', qty: '10', rate: '60' },
      ],
    }),
  );
  await post(admin, '/api/stock-receipts', {
    date: day(8),
    vendorOrderId: poId,
    lines: [{ productId: sw, qty: '5', unitCost: '120' }],
  });
  await post(admin, '/api/bills', {
    supplierId: depot,
    vendorOrderId: poId,
    date: day(19),
    lines: [{ vendorOrderLineId: poLine(2), description: 'Crane hire', qty: '1', rate: '1000' }],
  });
  await post(admin, '/api/payments', {
    direction: 'OUT',
    supplierId: depot,
    date: day(12),
    method: 'BANK',
    amount: '500',
    allocations: [{ docType: 'BILL', docId: firstBill, amount: '500' }],
  });
  await post(admin, '/api/bills', {
    supplierId: crane,
    date: day(21),
    lines: [{ description: 'Scaffold hire', qty: '1', rate: '700' }],
  });

  // Expenses, and the month's payroll paid today
  const fuel = idOf(await admin.post('/api/expense-categories').set(CSRF).send({ name: 'Fuel' }));
  const rent = idOf(await admin.post('/api/expense-categories').set(CSRF).send({ name: 'Rent' }));
  const spend = (categoryId: string, date: string, amount: string) =>
    post(admin, '/api/expenses', { categoryId, date, amount, method: 'CASH' });
  await spend(fuel, day(11), '300');
  await spend(rent, day(22), '1000');
  const wrong = idOf(await spend(fuel, day(13), '50'));
  expect(
    (await admin.post(`/api/expenses/${wrong}/void`).set(CSRF).send({ reason: 'Entered twice' })).status,
  ).toBe(200);

  const worker = idOf(
    await admin.post('/api/employees').set(CSRF).send({
      name: 'Rafiq Hasan',
      phone: '01719000001',
      designation: 'Technician',
      workUnit: 'ENGINEERING',
      employmentType: 'PERMANENT',
      gender: 'MALE',
      joinDate: '2025-01-01',
    }),
  );
  const structure = await admin
    .put(`/api/salary-structures/${worker}`)
    .set(CSRF)
    .send({ basic: '20000', effectiveFrom: '2025-01-01', components: [] });
  expect(structure.status).toBe(200);
  const opened = await admin.post('/api/payroll-runs').set(CSRF).send({ month: MONTH });
  expect(opened.status).toBe(201);
  const run = z.object({ data: runViewSchema }).parse(opened.body).data;
  expect((await admin.post(`/api/payroll-runs/${run.id}/approve`).set(CSRF)).status).toBe(200);
  const paid = await admin
    .post(`/api/payroll-runs/${run.id}/mark-paid`)
    .set(CSRF)
    .send({ date: TODAY, method: 'CASH' });
  expect(paid.status).toBe(200);
  return { salary: run.totalNet, products: [sw, lamp] };
}

/** The money figures of a P&L, for adding two ranges together. */
const figures = (r: ProfitLossReport): string[] => [
  r.revenue.amount,
  r.challanCost.amount,
  r.billCost.amount,
  r.grossProfit,
  r.expensesTotal,
  r.netProfit,
];

describe('M6 gate', () => {
  it('FR-B7-03 FR-B8-05 every Engineering report reconciles with a seeded month', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { salary, products } = await seed(admin);
    const get = async <S extends z.ZodType>(name: string, range: { from: string; to: string }, schema: S) => {
      const res = await admin.get(`/api/reports/${name}?${q(range)}`);
      expect(res.status, name).toBe(200);
      return schema.parse(res.body.data);
    };
    const xlsx = (name: string, sheet: string) =>
      lastRow(admin, `/api/reports/${name}/export?${q(WHOLE)}&format=xlsx`, sheet);

    // Receivables and payables: closing today = cached balance; totals = the dashboard; the halves chain
    const dashboard = dashboardViewSchema.parse((await admin.get('/api/dashboard')).body.data);
    const customers = await Customer.find({}, { balance: 1 }).lean();
    const suppliers = await Supplier.find({}, { balance: 1 }).lean();
    const sides = [
      { name: 'receivables', sheet: 'Receivables', parties: customers, total: dashboard.receivables.total },
      { name: 'payables', sheet: 'Payables', parties: suppliers, total: dashboard.payables.total },
    ];
    for (const side of sides) {
      const whole = await get(side.name, WHOLE, partyDuesReportSchema);
      const first = await get(side.name, FIRST, partyDuesReportSchema);
      const second = await get(side.name, SECOND, partyDuesReportSchema);
      const balanceOf = new Map(side.parties.map((p) => [String(p._id), fromPaisa(p.balance)]));
      for (const row of whole.rows)
        expect(row.closing, `${side.name} ${row.name}`).toBe(balanceOf.get(row.id));
      expect(whole.totals.closing, side.name).toBe(side.total);
      expect(whole.totals.closing, side.name).toBe(sum(whole.rows.map((r) => r.closing)));
      for (const row of second.rows) {
        const before = first.rows.find((r) => r.id === row.id)?.closing ?? '0.00';
        expect(row.opening, `${side.name} ${row.name}`).toBe(before);
      }
      expect(sum([first.totals.charged, second.totals.charged]), side.name).toBe(whole.totals.charged);
      expect(sum([first.totals.paid, second.totals.paid]), side.name).toBe(whole.totals.paid);
      expect((await xlsx(side.name, side.sheet)).Closing).toBe(Number(whole.totals.closing));
    }
    // The voided invoice and payment count on their own dates, so each nets to nothing
    const receivables = await get('receivables', WHOLE, partyDuesReportSchema);
    expect(receivables.rows.map((r) => [r.name, r.opening, r.charged, r.paid, r.closing])).toEqual([
      ['Akij Steel Ltd', '2000.00', '1150.00', '1000.00', '2150.00'],
      ['BSRM', '0.00', '900.00', '0.00', '900.00'],
    ]);
    const payables = await get('payables', WHOLE, partyDuesReportSchema);
    expect(payables.rows.map((r) => [r.name, r.opening, r.charged, r.paid, r.closing])).toEqual([
      ['Switch Depot', '3000.00', '2200.00', '500.00', '4700.00'],
      ['Crane Co', '0.00', '700.00', '0.00', '700.00'],
    ]);

    // Stock: closing today = stock; value = stock × average cost; the halves chain
    const stock = await get('stock', WHOLE, stockReportSchema);
    const stockFirst = await get('stock', FIRST, stockReportSchema);
    const stockSecond = await get('stock', SECOND, stockReportSchema);
    let value = 0;
    for (const id of products) {
      const p = await Product.findById(id).lean();
      expect(toMilli(stock.rows.find((r) => r.id === id)?.closing ?? '0')).toBe(p?.stockQty);
      value += costValue(p?.stockQty ?? 0, p?.avgCost ?? 0);
      const before = stockFirst.rows.find((r) => r.id === id)?.closing;
      expect(stockSecond.rows.find((r) => r.id === id)?.opening).toBe(before);
    }
    expect(stock.totalValue).toBe(fromPaisa(value));
    expect(stock.rows.map((r) => [r.code, r.opening, r.in, r.out, r.closing])).toEqual([
      ['LMP-1', '20.000', '0.000', '5.000', '15.000'],
      ['SW-1', '10.000', '5.000', '5.000', '10.000'],
    ]);
    expect((await xlsx('stock', 'Stock')).Value).toBe(Number(stock.totalValue));

    // Expenses: the active expenses in the range, payroll's salary included
    const expenses = await get('expenses', WHOLE, expensesReportSchema);
    const listed = await admin.get(`/api/expenses?status=ACTIVE&${q(WHOLE)}&limit=100`);
    const listedAmounts = z
      .array(z.object({ amount: z.string() }))
      .parse(listed.body.data)
      .map((e) => e.amount);
    expect(expenses.total).toBe(sum(listedAmounts));
    expect(expenses.total).toBe(sum(['300', '1000', salary]));
    const salaryCategory = (await ExpenseCategory.findOne({ isSystem: true }).lean())?.name;
    expect(expenses.byCategory.find((c) => c.name === salaryCategory)?.amount).toBe(salary);
    expect((await xlsx('expenses', 'By category')).Amount).toBe(Number(expenses.total));

    // Challan cost: the active challans at their saved cost
    const challans = await get('challan-cost', WHOLE, challanCostReportSchema);
    expect(challans.rows.map((r) => [r.customer.name, r.cost])).toEqual([
      ['Akij Steel Ltd', '450.00'],
      ['BSRM', '300.00'],
    ]);
    expect(challans.total).toBe('750.00');
    expect((await xlsx('challan-cost', 'Challan cost')).Cost).toBe(750);

    // Profit and loss: the owner's rule on hand-worked figures; the halves add up to the whole
    const pl = await get('profit-loss', WHOLE, profitLossReportSchema);
    const invoices = await admin.get(`/api/eng-invoices?status=ACTIVE&${q(WHOLE)}&limit=100`);
    expect(invoices.body.meta.total).toBe(2);
    expect(pl).toMatchObject({
      // 1,000 + 900 without VAT; the voided invoice doesn't count
      revenue: { invoices: 2, amount: '1900.00' },
      challanCost: { challans: 2, amount: challans.total },
      // sand 600 + crane 1,000 + scaffold 700; the switches went into stock
      billCost: { lines: 3, amount: '2300.00' },
      grossProfit: '-1150.00',
      expensesTotal: expenses.total,
      netProfit: sum(['-1150.00', `-${expenses.total}`]),
    });
    const first = figures(await get('profit-loss', FIRST, profitLossReportSchema));
    const second = figures(await get('profit-loss', SECOND, profitLossReportSchema));
    expect(first.map((v, i) => sum([v, second[i] ?? '0']))).toEqual(figures(pl));
    expect((await xlsx('profit-loss', 'Profit and loss')).Amount).toBe(Number(pl.netProfit));
  });

  it('NFR-5 a report and its Excel on 20,000 rows each take under 10 s', { timeout: 120_000 }, async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const fuel = idOf(await admin.post('/api/expense-categories').set(CSRF).send({ name: 'Fuel' }));
    const ROWS = 20_000;
    await Expense.insertMany(
      Array.from({ length: ROWS }, (_, i) => ({
        expenseNo: `EXP-NFR-${String(i).padStart(6, '0')}`,
        date: day((i % 28) + 1),
        category: fuel,
        amount: 100 + (i % 500),
        method: 'CASH',
        note: `Row ${String(i)}`,
      })),
    );
    const range = `from=${day(1)}&to=${day(28)}`;

    let started = performance.now();
    const view = await admin.get(`/api/reports/expenses?${range}`);
    const viewMs = performance.now() - started;
    expect(view.status).toBe(200);
    expect(expensesReportSchema.parse(view.body.data).rows).toHaveLength(ROWS);
    expect(viewMs).toBeLessThan(10_000);

    started = performance.now();
    const file = await download(admin, `/api/reports/expenses/export?${range}&format=xlsx`);
    const fileMs = performance.now() - started;
    expect(file.byteLength).toBeGreaterThan(0);
    expect(fileMs).toBeLessThan(10_000);
  });
});
