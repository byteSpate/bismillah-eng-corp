import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

let keySeq = 0;
const key = () => `receipt-key-${String(++keySeq).padStart(4, '0')}`;
const TODAY = todayBizDate();

/** A lamp (pc) with 5 in stock, a retail customer, and a sale of 2 to them at ৳100 with nothing paid. */
async function seed(agent: TestAgent): Promise<{ customerId: string; saleId: string }> {
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Lighting' });
  const piece = await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const lamp = await agent
    .post('/api/products')
    .set(CSRF)
    .send({ code: 'LMP-1', name: 'LED lamp', categoryId: category.body.data.id, unitId: piece.body.data.id, buyPrice: '60', shopPrice: '100', wholesalePrice: '90', minStock: '0' });
  const supplier = await agent.post('/api/suppliers').set(CSRF).send({ name: 'Lamp Traders' });
  await agent
    .post('/api/purchases')
    .set(CSRF)
    .set('Idempotency-Key', key())
    .send({ supplierId: supplier.body.data.id, date: TODAY, items: [{ productId: lamp.body.data.id, qty: '5', unitCost: '60' }], receiveNow: true });
  const customer = await agent.post('/api/customers').set(CSRF).send({ name: 'Karim Electric', type: 'RETAIL', phone: '01812345678' });
  const sale = await agent
    .post('/api/sales')
    .set(CSRF)
    .set('Idempotency-Key', key())
    .send({ date: TODAY, customerId: customer.body.data.id, items: [{ productId: lamp.body.data.id, qty: '2', unitPrice: '100' }], vatRate: '0', payments: [] });
  expect(sale.status).toBe(201);
  return { customerId: String(customer.body.data.id), saleId: String(sale.body.data.id) };
}

describe('FR-A4-06 customer payments API', () => {
  it('FR-A4-06 staff take a later payment against a sale, print the receipt, and see only receipts; Admin voids it', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { customerId, saleId } = await seed(admin);
    const { agent: staff } = await loginAs('SHOWROOM_STAFF');

    const dues = await staff.get('/api/payments/customer-dues').query({ customerId });
    expect(dues.status).toBe(200);
    expect(dues.body.data).toMatchObject({ balance: '200.00', credit: '0.00', opening: null, sales: [{ id: saleId, due: '200.00' }] });

    const body = { direction: 'IN', customerId, date: TODAY, method: 'BKASH', amount: '250', reference: 'TX-778', allocations: [{ docType: 'SALE', docId: saleId, amount: '200' }] };
    expect((await staff.post('/api/payments').set(CSRF).send(body)).body.error.code).toBe('VALIDATION_FAILED'); // no key
    const over = await staff.post('/api/payments').set(CSRF).set('Idempotency-Key', key()).send({ ...body, allocations: [{ docType: 'SALE', docId: saleId, amount: '201' }] });
    expect(over.status).toBe(409);
    expect(over.body.error).toMatchObject({ code: 'OVER_PAYMENT', details: [{ path: 'allocations.0.amount' }] });

    const k = key();
    const created = await staff.post('/api/payments').set(CSRF).set('Idempotency-Key', k).send(body);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ direction: 'IN', method: 'BKASH', amount: '250.00', allocated: '200.00', unallocated: '50.00', party: { name: 'Karim Electric' } });
    const replay = await staff.post('/api/payments').set(CSRF).set('Idempotency-Key', k).send(body);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body.data.id).toBe(created.body.data.id);

    const id = String(created.body.data.id);
    expect((await staff.get(`/api/payments/${id}`)).body.data.paymentNo).toMatch(/^MR-/);
    const pdf = await staff.get(`/api/payments/${id}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const listed = await staff.get('/api/payments').query({ direction: 'IN', customerId });
    expect(listed.body.data.map((p: { id: string }) => p.id)).toEqual([id]);
    expect((await staff.get(`/api/sales/${saleId}`)).body.data.paymentStatus).toBe('PAID');
    expect((await staff.get('/api/customers/' + customerId)).body.data.balance).toBe('-50.00');

    // Staff can't see or make supplier vouchers, nor void.
    expect((await staff.get('/api/payments')).status).toBe(403);
    expect((await staff.get('/api/payments/dues')).status).toBe(403);
    expect((await staff.post('/api/payments').set(CSRF).set('Idempotency-Key', key()).send({ ...body, direction: 'OUT', customerId: undefined, supplierId: customerId, allocations: [] })).status).toBe(403);
    expect((await staff.post(`/api/payments/${id}/void`).set(CSRF).send({ reason: 'Wrong customer' })).status).toBe(403);

    const voided = await admin.post(`/api/payments/${id}/void`).set(CSRF).send({ reason: 'Bounced transfer' });
    expect(voided.body.data.status).toBe('VOIDED');
    expect((await admin.get(`/api/sales/${saleId}`)).body.data).toMatchObject({ paymentStatus: 'DUE', due: '200.00' });
    expect((await admin.get('/api/customers/' + customerId)).body.data.balance).toBe('200.00');
  });
});
