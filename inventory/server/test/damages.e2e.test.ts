import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

const TODAY = todayBizDate();

describe('FR-A6-01 / FR-A6-03 damage API', () => {
  it('FR-A6-01 / FR-A6-03 staff report damage; Manager lists and prints it; only Admin writes off', async () => {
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
      .set('Idempotency-Key', 'dmg-buy-0001')
      .send({ supplierId: supplier.body.data.id, date: TODAY, items: [{ productId, qty: '5', unitCost: '60' }], receiveNow: true });

    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    const body = { date: TODAY, productId, qty: '2', type: 'BROKEN', reason: 'Fell off the shelf' };
    expect((await staff.post('/api/damages').set(CSRF).send(body)).body.error.code).toBe('VALIDATION_FAILED'); // no key
    const tooMany = await staff.post('/api/damages').set(CSRF).set('Idempotency-Key', 'dmg-0001').send({ ...body, qty: '6' });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', details: [{ path: 'qty' }] });
    const created = await staff.post('/api/damages').set(CSRF).set('Idempotency-Key', 'dmg-0002').send(body);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ qty: '2.000', state: 'HELD', value: '120.00' });
    const id = String(created.body.data.id);
    expect((await staff.get('/api/damages')).status).toBe(403);
    expect((await staff.get(`/api/damages/${id}`)).status).toBe(403);

    const { agent: manager } = await loginAs('MANAGER');
    const listed = await manager.get('/api/damages').query({ state: 'HELD' });
    expect(listed.body.data.map((d: { id: string }) => d.id)).toEqual([id]);
    const pdf = await manager.get('/api/damages/report.pdf').query({ from: TODAY, to: TODAY });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((await manager.post(`/api/damages/${id}/write-off`).set(CSRF).send({ reason: 'Cracked' })).status).toBe(403);

    expect((await admin.post(`/api/damages/${id}/write-off`).set(CSRF).send({ reason: 'x' })).status).toBe(400);
    const off = await admin.post(`/api/damages/${id}/write-off`).set(CSRF).send({ reason: 'Cracked glass' });
    expect(off.body.data).toMatchObject({ state: 'WRITTEN_OFF', heldQty: '0.000' });
    expect((await admin.post(`/api/damages/${id}/restore`).set(CSRF).send({})).status).toBe(422);
    const product = await admin.get(`/api/products/${productId}`);
    expect(product.body.data.stockQty).toBe('3.000');
  });
});
