import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import { dashboardViewSchema } from '@shared/schemas/dashboard';
import { OpeningBalance } from '../src/modules/opening/opening.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

const TODAY = todayBizDate();
let keySeq = 0;
const key = () => `dash-${String(++keySeq).padStart(5, '0')}`;
async function post(agent: TestAgent, path: string, body: object, status = 201) {
  const res = await agent.post(path).set(CSRF).set('Idempotency-Key', key()).send(body);
  expect(res.status, `${path} ${JSON.stringify(res.body.error ?? null)}`).toBe(status);
  return res;
}
const idOf = (res: { body: { data: { id: string } } }): string => res.body.data.id;
const dashboardOf = async (agent: TestAgent) => {
  const res = await agent.get('/api/dashboard');
  expect(res.status).toBe(200);
  return dashboardViewSchema.parse(res.body.data);
};

/**
 * Today: lamps and fans bought on credit from Lamp Traders (3,100); Karim buys 3 lamps and a fan on
 * credit (1,300) and exchanges a lamp for another fan, paying the difference; a walk-in pays for
 * 2 lamps (200); another walk-in sale is voided. A bulb with no stock sits below its minimum.
 */
async function seed(admin: TestAgent) {
  const category = await admin.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const piece = await admin
    .post('/api/units')
    .set(CSRF)
    .send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const product = async (code: string, name: string, shop: string, minStock: string) =>
    idOf(
      await admin.post('/api/products').set(CSRF).send({
        code,
        name,
        categoryId: category.body.data.id,
        unitId: piece.body.data.id,
        buyPrice: '50',
        shopPrice: shop,
        wholesalePrice: shop,
        minStock,
      }),
    );
  const lamp = await product('LMP-1', 'LED lamp', '100', '8');
  const fan = await product('FAN-1', 'Ceiling fan', '1000', '0');
  await product('BLB-1', 'Bulb', '40', '10');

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
    vatRate: '0',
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
    payments: [{ method: 'CASH', amount: '700' }],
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
  return { lamp, fan };
}

describe('M6 Inventory dashboard', () => {
  it('FR-A8-02 Admin and Manager see today, dues, low stock and this month’s top products; staff see today only', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { lamp, fan } = await seed(admin);
    const today = { sales: { count: 2, total: '1500.00' }, purchases: { count: 1, total: '3100.00' } };

    for (const role of ['ADMIN', 'MANAGER'] as const) {
      const view = await dashboardOf(role === 'ADMIN' ? admin : (await loginAs(role)).agent);
      expect(view.date).toBe(TODAY);
      expect(view.today).toEqual(today);
      expect(view.full).toMatchObject({
        openingLocked: false,
        customerDues: {
          total: '1300.00',
          customers: 1,
          top: [{ name: 'Karim Electric', balance: '1300.00' }],
        },
        supplierDues: { total: '3100.00', suppliers: 1, top: [{ name: 'Lamp Traders', balance: '3100.00' }] },
      });
      // Lamps: 10 − 3 − 2 + 1 back = 6, at or below 8; the bulb has none
      expect(view.full?.lowStock).toEqual({
        count: 2,
        items: [
          {
            id: expect.any(String),
            code: 'BLB-1',
            name: 'Bulb',
            unit: 'pc',
            stockQty: '0.000',
            minStock: '10.000',
          },
          { id: lamp, code: 'LMP-1', name: 'LED lamp', unit: 'pc', stockQty: '6.000', minStock: '8.000' },
        ],
      });
      // The fan: 1,000 (the voided one doesn't count). Lamps: 300 less the one returned = 200, plus 200
      expect(view.full?.topProducts).toEqual({
        from: `${TODAY.slice(0, 7)}-01`,
        items: [
          { id: fan, code: 'FAN-1', name: 'Ceiling fan', unit: 'pc', qty: '1.000', amount: '1000.00' },
          { id: lamp, code: 'LMP-1', name: 'LED lamp', unit: 'pc', qty: '4.000', amount: '400.00' },
        ],
      });
    }

    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    const daily = await dashboardOf(staff);
    expect(daily).toEqual({ date: TODAY, today, full: null });
  });

  it('FR-A8-02 an empty shop: zeros, nothing listed, and a locked opening shows as locked', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    // Locking needs opening lines (app-flow.md §4.1), which this empty shop doesn't have
    await OpeningBalance.updateOne(
      { _id: 'singleton' },
      { $set: { status: 'LOCKED', asOfDate: TODAY, lockedAt: new Date() } },
      { upsert: true },
    );
    const view = await dashboardOf(admin);
    expect(view).toEqual({
      date: TODAY,
      today: { sales: { count: 0, total: '0.00' }, purchases: { count: 0, total: '0.00' } },
      full: {
        openingLocked: true,
        customerDues: { total: '0.00', customers: 0, top: [] },
        supplierDues: { total: '0.00', suppliers: 0, top: [] },
        lowStock: { count: 0, items: [] },
        topProducts: { from: `${TODAY.slice(0, 7)}-01`, items: [] },
      },
    });
  });
});
