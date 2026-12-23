import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { todayBizDate } from '@shared/dates';
import {
  dailyReportSchema,
  damagesReportSchema,
  exchangesReportSchema,
  expensesReportSchema,
  INV_REPORTS,
  partyDuesReportSchema,
  profitLossReportSchema,
  purchasesReportSchema,
  salesByCategoryReportSchema,
  salesReportSchema,
  stockReportSchema,
} from '@shared/schemas/reports';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

const TODAY = todayBizDate();
const DAY = { from: TODAY, to: TODAY };
let keySeq = 0;
const key = () => `rep-${String(++keySeq).padStart(5, '0')}`;
async function post(agent: TestAgent, path: string, body: object, status = 201) {
  const res = await agent.post(path).set(CSRF).set('Idempotency-Key', key()).send(body);
  expect(res.status, `${path} ${JSON.stringify(res.body.error ?? null)}`).toBe(status);
  return res;
}
const idOf = (res: { body: { data: { id: string } } }): string => res.body.data.id;
const SCHEMAS = {
  'profit-loss': profitLossReportSchema,
  sales: salesReportSchema,
  'sales-by-category': salesByCategoryReportSchema,
  purchases: purchasesReportSchema,
  stock: stockReportSchema,
  exchanges: exchangesReportSchema,
  damages: damagesReportSchema,
  'customer-dues': partyDuesReportSchema,
  'supplier-dues': partyDuesReportSchema,
  expenses: expensesReportSchema,
};
async function report<T>(
  agent: TestAgent,
  name: keyof typeof SCHEMAS,
  schema: z.ZodType<T>,
  query: object = DAY,
): Promise<T> {
  const res = await agent.get(`/api/reports/${name}`).query(query);
  expect(res.status, `${name} ${JSON.stringify(res.body.error ?? null)}`).toBe(200);
  return schema.parse(res.body.data);
}

/**
 * Today, worked out by hand:
 * - bought on credit from Lamp Traders: 10 lamps at 60 and 5 fans at 500 (3,100);
 * - Karim buys 3 lamps at 100 and a fan at 1,000 on credit, VAT 10% (1,430; cost 680);
 * - Karim swaps a lamp (110 back with its VAT, 100 without) for a fan at 800 + 10% (880), paying 770;
 * - a walk-in pays cash for 2 lamps at 100 (cost 120); another walk-in sale is voided;
 * - rent of 500 is paid, and a broken lamp (cost 60) is written off.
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
  const supplierId = idOf(await admin.post('/api/suppliers').set(CSRF).send({ name: 'Lamp Traders' }));
  await post(admin, '/api/purchases', {
    supplierId,
    date: TODAY,
    items: [
      { productId: lamp, qty: '10', unitCost: '60' },
      { productId: fan, qty: '5', unitCost: '500' },
    ],
    receiveNow: true,
  });
  const customerId = idOf(
    await admin
      .post('/api/customers')
      .set(CSRF)
      .send({ name: 'Karim Electric', type: 'RETAIL', phone: '01812345678' }),
  );
  const sale = await post(admin, '/api/sales', {
    date: TODAY,
    customerId,
    items: [
      { productId: lamp, qty: '3', unitPrice: '100' },
      { productId: fan, qty: '1', unitPrice: '1000' },
    ],
    vatRate: '10',
    payments: [],
  });
  const returnable = (await admin.get('/api/exchanges/returnable').query({ q: sale.body.data.saleNo })).body
    .data[0].lines;
  const lampLine = returnable.find((l: { product: { id: string } }) => l.product.id === lamp).saleItemId;
  await post(admin, '/api/exchanges', {
    saleId: sale.body.data.id,
    date: TODAY,
    returnLines: [{ saleItemId: lampLine, qty: '1', condition: 'GOOD' }],
    issueLines: [{ productId: fan, qty: '1', unitPrice: '800' }],
    settlement: 'CUSTOMER_PAYS',
    payments: [{ method: 'CASH', amount: '770' }],
  });
  const walkIn = (productId: string, qty: string, price: string, amount: string) =>
    post(admin, '/api/sales', {
      date: TODAY,
      customerId: null,
      items: [{ productId, qty, unitPrice: price }],
      vatRate: '0',
      payments: [{ method: 'CASH', amount }],
    });
  await walkIn(lamp, '2', '100', '200');
  const wrong = await walkIn(fan, '1', '1000', '1000');
  expect(
    (
      await admin
        .post(`/api/sales/${idOf(wrong)}/void`)
        .set(CSRF)
        .send({ reason: 'Rang up twice' })
    ).status,
  ).toBe(200);

  const rent = idOf(await admin.post('/api/expense-categories').set(CSRF).send({ name: 'Rent' }));
  await post(admin, '/api/expenses', {
    date: TODAY,
    categoryId: rent,
    amount: '500',
    method: 'CASH',
    note: 'December rent',
  });
  const damage = await post(admin, '/api/damages', {
    date: TODAY,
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
  return { lamp, fan };
}

describe('M6 Inventory reports', () => {
  it('FR-A8-03 every report reads the seeded day by the owner’s rules; voided documents never count', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { lamp, fan } = await seed(admin);

    // P&L (owner, 2026-12-22): 1,500 + 800 − 100 = 2,200; cost 800 + 500 − 60 = 1,240; less 60 and 500
    expect(await report(admin, 'profit-loss', SCHEMAS['profit-loss'])).toMatchObject({
      sales: { count: 2, amount: '1500.00' },
      replacements: { count: 1, amount: '800.00' },
      returns: { count: 1, amount: '100.00' },
      netSales: '2200.00',
      costOfGoods: { sold: '800.00', issued: '500.00', returned: '60.00', amount: '1240.00' },
      grossProfit: '960.00',
      damageWrittenOff: '60.00',
      expenses: [{ name: 'Rent', amount: '500.00' }],
      expensesTotal: '500.00',
      netProfit: '400.00',
    });
    // By category: the same net sales (no invoice discount here)
    expect(await report(admin, 'sales-by-category', SCHEMAS['sales-by-category'])).toMatchObject({
      rows: [{ name: 'Electrical', qty: '6.000', amount: '2200.00' }],
      total: '2200.00',
    });

    expect(await report(admin, 'sales', SCHEMAS['sales'])).toMatchObject({
      rows: [
        {
          customer: { name: 'Karim Electric' },
          net: '1300.00',
          vat: '130.00',
          total: '1430.00',
          paid: '0.00',
        },
        {
          customer: { id: null, name: 'Walk-in' },
          net: '200.00',
          vat: '0.00',
          total: '200.00',
          paid: '200.00',
        },
      ],
      totals: { count: 2, net: '1500.00', vat: '130.00', total: '1630.00', paid: '200.00' },
    });
    expect(await report(admin, 'purchases', SCHEMAS['purchases'])).toMatchObject({
      rows: [{ supplier: { name: 'Lamp Traders' }, total: '3100.00', paid: '0.00' }],
      totals: { count: 1, total: '3100.00' },
    });
    expect(await report(admin, 'exchanges', SCHEMAS['exchanges'])).toMatchObject({
      rows: [
        { customer: { name: 'Karim Electric' }, returned: '110.00', issued: '880.00', difference: '770.00' },
      ],
      totals: { count: 1, difference: '770.00' },
    });
    expect(await report(admin, 'damages', SCHEMAS['damages'])).toMatchObject({
      rows: [
        {
          product: { id: lamp, code: 'LMP-1' },
          type: 'Broken',
          qty: '1.000',
          value: '60.00',
          state: 'Written off',
        },
      ],
      totals: { count: 1, value: '60.00' },
    });
    // Saleable stock: lamps 10 + 1 back − 3 − 2 − 1 damaged = 5; fans 5 − 1 − 1 (the void nets out) = 3
    const stock = await report(admin, 'stock', SCHEMAS['stock']);
    expect(stock.rows).toMatchObject([
      { id: fan, opening: '0.000', closing: '3.000', value: '1500.00' },
      { id: lamp, opening: '0.000', in: '11.000', out: '6.000', closing: '5.000', value: '300.00' },
    ]);
    expect(stock.totalValue).toBe('1800.00');
    // Dues: Karim 1,430 + 770 charged, 770 paid; Lamp Traders 3,100
    expect(await report(admin, 'customer-dues', SCHEMAS['customer-dues'])).toMatchObject({
      rows: [
        { name: 'Karim Electric', opening: '0.00', charged: '2200.00', paid: '770.00', closing: '1430.00' },
      ],
      totals: { closing: '1430.00' },
    });
    expect((await report(admin, 'supplier-dues', SCHEMAS['supplier-dues'])).totals).toEqual({
      opening: '0.00',
      charged: '3100.00',
      paid: '0.00',
      closing: '3100.00',
    });
    expect((await report(admin, 'expenses', SCHEMAS['expenses'])).total).toBe('500.00');

    // A range before today: nothing in it, and nothing carried in
    const before = { from: '2020-01-01', to: '2020-01-31' };
    expect((await report(admin, 'profit-loss', SCHEMAS['profit-loss'], before)).netProfit).toBe('0.00');
    expect((await report(admin, 'customer-dues', SCHEMAS['customer-dues'], before)).rows).toEqual([]);
    // A range after today carries today's closing in as opening
    const next = await report(admin, 'customer-dues', SCHEMAS['customer-dues'], {
      from: '2099-01-01',
      to: '2099-01-31',
    });
    expect(next.rows[0]).toMatchObject({ opening: '1430.00', charged: '0.00', closing: '1430.00' });

    // The counter day (owner, 2026-12-22): the same for every role, no costs
    const staff = (await loginAs('SHOWROOM_STAFF')).agent;
    const daily = async (agent: TestAgent) => {
      const res = await agent.get('/api/reports/daily').query({ date: TODAY });
      expect(res.status).toBe(200);
      return dailyReportSchema.parse(res.body.data);
    };
    const counter = await daily(staff);
    expect(counter).toMatchObject({
      date: TODAY,
      sales: { count: 2, vat: '130.00', total: '1630.00' },
      received: { byMethod: [{ method: 'Cash', count: 2, amount: '970.00' }], total: '970.00' },
      exchanges: { count: 1, difference: '770.00' },
      refunds: { count: 0, amount: '0.00' },
    });
    expect(await daily(admin)).toEqual(counter);
    expect(JSON.stringify(counter)).not.toMatch(/cost/i);
  });

  it('FR-A8-03 staff get only the Daily report; Manager gets all; bad ranges are refused; every report exports', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { agent: manager } = await loginAs('MANAGER');
    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    for (const name of INV_REPORTS) {
      expect((await staff.get(`/api/reports/${name}`).query(DAY)).status, name).toBe(403);
      expect((await staff.get(`/api/reports/${name}/export`).query(DAY)).status, name).toBe(403);
      expect((await manager.get(`/api/reports/${name}`).query(DAY)).status, name).toBe(200);
    }
    expect((await admin.get('/api/reports/nope').query(DAY)).status).toBe(400);
    const backwards = await admin.get('/api/reports/sales').query({ from: TODAY, to: '2020-01-01' });
    expect(backwards.status).toBe(400);
    expect(backwards.body.error.code).toBe('VALIDATION_FAILED');
    expect((await staff.get('/api/reports/daily').query({ date: 'today' })).status).toBe(400);

    await seed(admin);
    for (const name of [...INV_REPORTS, 'daily'] as const) {
      const path = `/api/reports/${name}/export`;
      const query = name === 'daily' ? { date: TODAY } : DAY;
      const agent = name === 'daily' ? staff : manager;
      const xlsx = await agent
        .get(path)
        .query({ ...query, format: 'xlsx' })
        .buffer(true);
      expect(xlsx.status, name).toBe(200);
      expect(xlsx.headers['content-type'], name).toContain('spreadsheetml');
      const pdf = await agent
        .get(path)
        .query({ ...query, format: 'pdf' })
        .buffer(true);
      expect(pdf.status, name).toBe(200);
      expect(pdf.headers['content-type'], name).toContain('application/pdf');
    }
  });
});
