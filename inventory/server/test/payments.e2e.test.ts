import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { CSRF, loginAs, testApp, useTestDb } from './helpers';

useTestDb();

/** A supplier with one ৳1,000 purchase on credit. */
async function seed(agent: TestAgent): Promise<{ supplierId: string; purchaseId: string; purchaseNo: string }> {
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const piece = await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const sw = await agent
    .post('/api/products')
    .set(CSRF)
    .send({ categoryId: category.body.data.id, unitId: piece.body.data.id, code: 'SW-1', name: 'Switch', buyPrice: '10', shopPrice: '12', wholesalePrice: '11', minStock: '0' });
  const supplier = await agent.post('/api/suppliers').set(CSRF).send({ name: 'Walton Traders' });
  const supplierId = String(supplier.body.data.id);
  const purchase = await agent
    .post('/api/purchases')
    .set(CSRF)
    .set('Idempotency-Key', 'seed-purchase-0001')
    .send({ supplierId, date: '2026-12-03', items: [{ productId: sw.body.data.id, qty: '10', unitCost: '100' }], receiveNow: true });
  return { supplierId, purchaseId: String(purchase.body.data.id), purchaseNo: String(purchase.body.data.purchaseNo) };
}

let keySeq = 0;
const key = () => `pay-key-${String(++keySeq).padStart(4, '0')}`;

describe('FR-A3-04 supplier payments API', () => {
  it('pays a purchase later with an advance left over, prints the voucher and voids; roles and the Idempotency-Key are enforced', async () => {
    const { agent } = await loginAs('ADMIN');
    const { supplierId, purchaseId, purchaseNo } = await seed(agent);

    const dues = await agent.get('/api/payments/dues').query({ supplierId });
    expect(dues.status).toBe(200);
    expect(dues.body.data).toMatchObject({ balance: '1000.00', advance: '0.00', opening: null, purchases: [{ id: purchaseId, purchaseNo, due: '1000.00' }] });

    const body = {
      direction: 'OUT',
      supplierId,
      date: '2026-12-10',
      method: 'BKASH',
      amount: '1200',
      reference: 'TX-77',
      allocations: [{ docType: 'PURCHASE', docId: purchaseId, amount: '1000' }],
    };
    expect((await agent.post('/api/payments').set(CSRF).send(body)).body.error.code).toBe('VALIDATION_FAILED'); // no key
    const tooMuch = await agent.post('/api/payments').set(CSRF).set('Idempotency-Key', key()).send({ ...body, amount: '900' });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.error.details[0].path).toBe('amount');
    expect((await agent.post('/api/payments').set(CSRF).set('Idempotency-Key', key()).send({ ...body, direction: 'IN' })).status).toBe(400);
    expect((await agent.post('/api/payments').set(CSRF).set('Idempotency-Key', key()).send({ ...body, method: 'CREDIT_BALANCE' })).status).toBe(400); // must be fully allocated

    const k = key();
    const created = await agent.post('/api/payments').set(CSRF).set('Idempotency-Key', k).send(body);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ paymentNo: 'PV-2026-000001', amount: '1200.00', allocated: '1000.00', unallocated: '200.00', party: { name: 'Walton Traders' } });
    const replay = await agent.post('/api/payments').set(CSRF).set('Idempotency-Key', k).send(body);
    expect(replay.headers['idempotent-replay']).toBe('true');
    const id = String(created.body.data.id);

    expect((await agent.get(`/api/purchases/${purchaseId}`)).body.data).toMatchObject({ paymentStatus: 'PAID', payments: [{ paymentNo: 'PV-2026-000001', amount: '1000.00' }] });
    expect((await agent.get('/api/payments/dues').query({ supplierId })).body.data).toMatchObject({ balance: '-200.00', advance: '200.00', purchases: [] });
    const list = await agent.get('/api/payments').query({ supplierId, q: 'tx-7' });
    expect(list.body.meta.total).toBe(1);
    expect((await agent.get('/api/payments').query({ method: 'CASH' })).body.meta.total).toBe(0);
    const pdf = await agent.get(`/api/payments/${id}/pdf`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const ledger = await agent.get(`/api/suppliers/${supplierId}/ledger`);
    expect(ledger.body.data.lines.map((l: { kind: string }) => l.kind)).toEqual(['PURCHASE', 'PAYMENT_OUT']);

    // Manager records and views but can't void; Showroom staff has no payments out at all.
    const { agent: manager } = await loginAs('MANAGER');
    expect((await manager.get('/api/payments')).status).toBe(200);
    expect((await manager.get('/api/payments/dues').query({ supplierId })).status).toBe(200);
    expect((await manager.post(`/api/payments/${id}/void`).set(CSRF).send({ reason: 'Not mine to void' })).status).toBe(403);
    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    expect((await staff.get('/api/payments')).status).toBe(403);
    expect((await staff.get(`/api/payments/${id}`)).status).toBe(403);
    expect((await staff.get(`/api/payments/${id}/pdf`)).status).toBe(403);
    expect((await staff.get('/api/payments/dues').query({ supplierId })).status).toBe(403);
    expect((await staff.post('/api/payments').set(CSRF).set('Idempotency-Key', key()).send(body)).status).toBe(403);
    expect((await request(testApp()).get('/api/payments')).status).toBe(401);

    expect((await agent.post(`/api/payments/${id}/void`).set(CSRF).send({ reason: 'x' })).status).toBe(400);
    const voided = await agent.post(`/api/payments/${id}/void`).set(CSRF).send({ reason: 'Wrong supplier' });
    expect(voided.body.data).toMatchObject({ status: 'VOIDED', void: { reason: 'Wrong supplier' } });
    expect((await agent.get(`/api/purchases/${purchaseId}`)).body.data).toMatchObject({ paymentStatus: 'DUE', due: '1000.00' });
    expect((await agent.get(`/api/suppliers/${supplierId}`)).body.data.balance).toBe('1000.00');
    expect((await agent.post(`/api/payments/${id}/void`).set(CSRF).send({ reason: 'Again please' })).status).toBe(422);
  });
});
