import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

const TODAY = todayBizDate();

describe('FR-A6-02 / FR-A6-03 supplier return API', () => {
  it('FR-A6-02 / FR-A6-03 Manager returns damage, prints the slip and settles it; staff are refused; only Admin voids', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const category = await admin.post('/api/categories').set(CSRF).send({ name: 'Lighting' });
    const piece = await admin.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
    const lamp = await admin
      .post('/api/products')
      .set(CSRF)
      .send({ code: 'LMP-1', name: 'LED lamp', categoryId: category.body.data.id, unitId: piece.body.data.id, buyPrice: '60', shopPrice: '100', wholesalePrice: '90', minStock: '0' });
    const productId = String(lamp.body.data.id);
    const supplier = await admin.post('/api/suppliers').set(CSRF).send({ name: 'Lamp Traders' });
    const supplierId = String(supplier.body.data.id);
    await admin
      .post('/api/purchases')
      .set(CSRF)
      .set('Idempotency-Key', 'srn-buy-0001')
      .send({ supplierId, date: TODAY, items: [{ productId, qty: '5', unitCost: '60' }], receiveNow: true });
    const damage = await admin
      .post('/api/damages')
      .set(CSRF)
      .set('Idempotency-Key', 'srn-dmg-0001')
      .send({ date: TODAY, productId, qty: '3', type: 'DEFECTIVE', reason: 'Flickers' });
    const damageId = String(damage.body.data.id);

    const body = { supplierId, date: TODAY, lines: [{ damageId, qty: '3', resolution: 'REPLACE' }] };
    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    expect((await staff.post('/api/supplier-returns').set(CSRF).set('Idempotency-Key', 'srn-0000').send(body)).status).toBe(403);
    expect((await staff.get('/api/supplier-returns')).status).toBe(403);

    const { agent: manager } = await loginAs('MANAGER');
    const over = await manager.post('/api/supplier-returns').set(CSRF).set('Idempotency-Key', 'srn-0001').send({ ...body, lines: [{ damageId, qty: '4', resolution: 'REPLACE' }] });
    expect(over.status).toBe(409);
    expect(over.body.error).toMatchObject({ code: 'OVER_RETURN', details: [{ path: 'lines.0.qty' }] });
    const created = await manager.post('/api/supplier-returns').set(CSRF).set('Idempotency-Key', 'srn-0002').send(body);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ state: 'SENT', value: '180.00', creditAmount: '0.00' });
    const id = String(created.body.data.id);

    const pdf = await manager.get(`/api/supplier-returns/${id}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');

    const got = await manager.post(`/api/supplier-returns/${id}/replacements`).set(CSRF).set('Idempotency-Key', 'srn-rep-0001').send({ date: TODAY, lines: [{ damageId, qty: '2' }] });
    expect(got.body.data).toMatchObject({ state: 'PARTLY_SETTLED' });
    const credited = await manager.post(`/api/supplier-returns/${id}/credit`).set(CSRF).set('Idempotency-Key', 'srn-crd-0001').send({ date: TODAY, lines: [{ damageId, qty: '1' }] });
    expect(credited.body.data).toMatchObject({ state: 'SETTLED', creditAmount: '60.00' });
    expect((await manager.post(`/api/supplier-returns/${id}/void`).set(CSRF).send({ reason: 'Wrong supplier' })).status).toBe(403);
    expect((await admin.post(`/api/supplier-returns/${id}/void`).set(CSRF).send({ reason: 'Wrong supplier' })).status).toBe(422);

    const product = await manager.get(`/api/products/${productId}`);
    expect(product.body.data.stockQty).toBe('4.000');
    const listed = await manager.get('/api/supplier-returns').query({ supplierId });
    expect(listed.body.data.map((r: { id: string }) => r.id)).toEqual([id]);
  });
});
