import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

let keySeq = 0;
const key = () => `sale-key-${String(++keySeq).padStart(4, '0')}`;
const TODAY = todayBizDate();

/** A lamp (pc) with 5 in stock at ৳60, and a retail customer. */
async function seed(agent: TestAgent): Promise<{ lamp: string; customerId: string }> {
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Lighting' });
  const piece = await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const lamp = await agent
    .post('/api/products')
    .set(CSRF)
    .send({ code: 'LMP-1', name: 'LED lamp', categoryId: category.body.data.id, unitId: piece.body.data.id, buyPrice: '60', shopPrice: '100', wholesalePrice: '90', minStock: '0' });
  const supplier = await agent.post('/api/suppliers').set(CSRF).send({ name: 'Lamp Traders' });
  const bought = await agent
    .post('/api/purchases')
    .set(CSRF)
    .set('Idempotency-Key', key())
    .send({ supplierId: supplier.body.data.id, date: TODAY, items: [{ productId: lamp.body.data.id, qty: '5', unitCost: '60' }], receiveNow: true });
  expect(bought.status).toBe(201);
  const customer = await agent.post('/api/customers').set(CSRF).send({ name: 'Karim Electric', type: 'RETAIL', phone: '01812345678' });
  return { lamp: String(lamp.body.data.id), customerId: String(customer.body.data.id) };
}

describe('FR-A4-01…07 sales API', () => {
  it('sells, replays, prints and voids a sale; roles, the key and staff limits are enforced', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { lamp, customerId } = await seed(admin);
    const { agent: staff } = await loginAs('SHOWROOM_STAFF');

    const config = await staff.get('/api/sales/pos-config');
    expect(config.body.data).toEqual({ vat: { defaultRate: '15', allowedRates: ['0', '5', '7.5', '10', '15'] } });

    const body = {
      date: TODAY,
      customerId,
      items: [{ productId: lamp, qty: '2', unitPrice: '100' }],
      vatRate: '15',
      payments: [{ method: 'CASH', amount: '150' }],
    };
    expect((await staff.post('/api/sales').set(CSRF).send(body)).body.error.code).toBe('VALIDATION_FAILED'); // no key
    expect((await staff.post('/api/sales').set(CSRF).set('Idempotency-Key', key()).send({ ...body, payments: [{ method: 'CASH', amount: '231' }] })).body.error.code).toBe(
      'VALIDATION_FAILED',
    ); // 230 total
    const walkInDue = await staff.post('/api/sales').set(CSRF).set('Idempotency-Key', key()).send({ ...body, customerId: null });
    expect(walkInDue.status).toBe(422);
    expect(walkInDue.body.error.message).toBe('Walk-in sales must be paid in full. Select or add a customer.');
    const tooMany = await staff.post('/api/sales').set(CSRF).set('Idempotency-Key', key()).send({ ...body, items: [{ productId: lamp, qty: '6', unitPrice: '100' }] });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', details: [{ path: 'items.0.qty', available: '5.000' }] });

    const k = key();
    const created = await staff.post('/api/sales').set(CSRF).set('Idempotency-Key', k).send(body);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ total: '230.00', vatAmount: '30.00', paidAmount: '150.00', due: '80.00', paymentStatus: 'PARTIAL', costTotal: null, createdBy: expect.any(String) });
    const replay = await staff.post('/api/sales').set(CSRF).set('Idempotency-Key', k).send(body);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body.data.id).toBe(created.body.data.id);
    const id = String(created.body.data.id);

    const asAdmin = await admin.get(`/api/sales/${id}`);
    expect(asAdmin.body.data.costTotal).toBe('120.00');
    const pdf = await staff.get(`/api/sales/${id}/pdf`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.length).toBeGreaterThan(1000);

    const summary = await staff.get('/api/sales/today-summary');
    expect(summary.body.data).toMatchObject({ count: 1, total: '230.00', cash: '150.00', due: '80.00' });
    const listed = await staff.get('/api/sales');
    expect(listed.body.meta.total).toBe(1);
    const customer = await admin.get(`/api/customers/${customerId}`);
    expect(customer.body.data.balance).toBe('80.00');

    expect((await staff.post(`/api/sales/${id}/void`).set(CSRF).send({ reason: 'Wrong item' })).status).toBe(403);
    const { agent: manager } = await loginAs('MANAGER');
    expect((await manager.post(`/api/sales/${id}/void`).set(CSRF).send({ reason: 'Wrong item' })).status).toBe(403);
    const voided = await admin.post(`/api/sales/${id}/void`).set(CSRF).send({ reason: 'Wrong item' });
    expect(voided.body.data).toMatchObject({ status: 'VOIDED', payments: [{ status: 'VOIDED' }] });
    expect((await admin.get(`/api/customers/${customerId}`)).body.data.balance).toBe('0.00');
    expect((await admin.get(`/api/products/${lamp}`)).body.data.stockQty).toBe('5.000');

  });
});
