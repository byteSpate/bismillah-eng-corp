import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

const TODAY = todayBizDate();

describe('FR-A5 exchange and refund API', () => {
  it('FR-A5-01 FR-A5-04 FR-A5-05 staff exchange against a sale found by number, request a refund, print the slip; only Admin decides and voids', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const category = await admin.post('/api/categories').set(CSRF).send({ name: 'Lighting' });
    const piece = await admin.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
    const lamp = await admin
      .post('/api/products')
      .set(CSRF)
      .send({ code: 'LMP-1', name: 'LED lamp', categoryId: category.body.data.id, unitId: piece.body.data.id, buyPrice: '60', shopPrice: '100', wholesalePrice: '90', minStock: '0' });
    const productId = String(lamp.body.data.id);
    const supplier = await admin.post('/api/suppliers').set(CSRF).send({ name: 'Lamp Traders' });
    await admin
      .post('/api/purchases')
      .set(CSRF)
      .set('Idempotency-Key', 'exc-buy-0001')
      .send({ supplierId: supplier.body.data.id, date: TODAY, items: [{ productId, qty: '5', unitCost: '60' }], receiveNow: true });
    const customer = await admin.post('/api/customers').set(CSRF).send({ name: 'Karim', phone: '01811111111', type: 'RETAIL' });
    const sold = await admin
      .post('/api/sales')
      .set(CSRF)
      .set('Idempotency-Key', 'exc-sale-0001')
      .send({ date: TODAY, customerId: customer.body.data.id, items: [{ productId, qty: '2', unitPrice: '100' }], vatRate: '0', payments: [{ method: 'CASH', amount: '200' }] });
    expect(sold.status).toBe(201);
    const saleNo = String(sold.body.data.saleNo);

    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    const found = await staff.get('/api/exchanges/returnable').query({ q: saleNo });
    expect(found.status).toBe(200);
    expect(found.body.data).toHaveLength(1);
    expect(found.body.data[0]).not.toHaveProperty('costTotal');
    const line = found.body.data[0].lines[0];
    expect(line).toMatchObject({ returnable: '2.000', net: '200.00' });

    const body = {
      saleId: sold.body.data.id,
      date: TODAY,
      returnLines: [{ saleItemId: line.saleItemId, qty: '1', condition: 'GOOD' }],
      settlement: 'REFUND_REQUESTED',
      reason: 'Wrong colour',
    };
    expect((await staff.post('/api/exchanges').set(CSRF).send(body)).body.error.code).toBe('VALIDATION_FAILED'); // no key
    const tooMany = await staff
      .post('/api/exchanges')
      .set(CSRF)
      .set('Idempotency-Key', 'exc-0001')
      .send({ ...body, returnLines: [{ ...body.returnLines[0], qty: '3' }] });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.details).toEqual([expect.objectContaining({ path: 'returnLines.0.qty' })]);
    const made = await staff.post('/api/exchanges').set(CSRF).set('Idempotency-Key', 'exc-0002').send(body);
    expect(made.status).toBe(201);
    expect(made.body.data).toMatchObject({ difference: '-100.00', settlement: 'REFUND_REQUESTED', refund: { status: 'REQUESTED' } });
    const replay = await staff.post('/api/exchanges').set(CSRF).set('Idempotency-Key', 'exc-0002').send(body);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body.data.id).toBe(made.body.data.id);

    const id = String(made.body.data.id);
    const slip = await staff.get(`/api/exchanges/${id}/pdf`);
    expect(slip.status).toBe(200);
    expect(slip.headers['content-type']).toBe('application/pdf');
    expect((await staff.get('/api/exchanges')).body.data.map((x: { id: string }) => x.id)).toEqual([id]);

    const refundId = String(made.body.data.refund.id);
    expect((await staff.get('/api/refunds')).body.data.map((r: { id: string }) => r.id)).toEqual([refundId]);
    expect((await staff.post(`/api/refunds/${refundId}/approve`).set(CSRF).send({ method: 'CASH' })).status).toBe(403);
    const { agent: manager } = await loginAs('MANAGER');
    expect((await manager.post(`/api/refunds/${refundId}/reject`).set(CSRF).send({ note: 'No cash today' })).status).toBe(403);
    expect((await manager.post(`/api/exchanges/${id}/void`).set(CSRF).send({ reason: 'Mistake' })).status).toBe(403);

    // The waiting request holds the credit, so nothing more can be asked for.
    const tooMuch = await staff
      .post('/api/refunds')
      .set(CSRF)
      .set('Idempotency-Key', 'rfd-0001')
      .send({ customerId: customer.body.data.id, amount: '1', reason: 'Asking again' });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error).toMatchObject({ code: 'OVER_PAYMENT', details: [{ path: 'amount' }] });

    expect((await admin.post(`/api/refunds/${refundId}/reject`).set(CSRF).send({ note: 'No' })).status).toBe(400);
    const rejected = await admin.post(`/api/refunds/${refundId}/reject`).set(CSRF).send({ note: 'Keep it as credit' });
    expect(rejected.body.data).toMatchObject({ status: 'REJECTED', decisionNote: 'Keep it as credit' });
    const dues = await admin.get('/api/payments/customer-dues').query({ customerId: customer.body.data.id });
    expect(dues.body.data).toMatchObject({ credit: '100.00', balance: '-100.00' });

    const voided = await admin.post(`/api/exchanges/${id}/void`).set(CSRF).send({ reason: 'Customer kept it after all' });
    expect(voided.status).toBe(200);
    expect(voided.body.data.status).toBe('VOIDED');
    const product = await admin.get(`/api/products/${productId}`);
    expect(product.body.data.stockQty).toBe('3.000');
  });
});
