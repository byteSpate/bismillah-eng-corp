import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { CSRF, loginAs, testApp, useTestDb } from './helpers';

useTestDb();

describe('FR-A7-03 stock adjustment API', () => {
  it('Admin saves a count with a reason; the reason is required; Manager and Showroom staff are refused', async () => {
    const { agent } = await loginAs('ADMIN');
    const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
    const piece = await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
    const sw = await agent
      .post('/api/products')
      .set(CSRF)
      .send({ categoryId: category.body.data.id, unitId: piece.body.data.id, code: 'SW-1', name: 'Switch', buyPrice: '10', shopPrice: '12', wholesalePrice: '11', minStock: '0' });
    const productId = String(sw.body.data.id);

    const body = { date: '2026-12-12', reason: 'Monthly count', lines: [{ productId, countedQty: '4' }] };
    expect((await agent.post('/api/stock-adjustments').set(CSRF).send(body)).body.error.code).toBe('VALIDATION_FAILED'); // no key
    const noReason = await agent.post('/api/stock-adjustments').set(CSRF).set('Idempotency-Key', 'adj-key-0001').send({ ...body, reason: ' ' });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.details[0].path).toBe('reason');
    const twice = await agent
      .post('/api/stock-adjustments')
      .set(CSRF)
      .set('Idempotency-Key', 'adj-key-0002')
      .send({ ...body, lines: [...body.lines, ...body.lines] });
    expect(twice.status).toBe(400);

    const created = await agent.post('/api/stock-adjustments').set(CSRF).set('Idempotency-Key', 'adj-key-0003').send(body);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ adjNo: 'ADJ-2026-000001', changedCount: 1, lines: [{ product: { code: 'SW-1' }, systemQty: '0.000', countedQty: '4.000', diffQty: '+4.000' }] });
    const id = String(created.body.data.id);

    expect((await agent.get(`/api/products/${productId}`)).body.data.stockQty).toBe('4.000');
    const list = await agent.get('/api/stock-adjustments').query({ q: 'adj-2026' });
    expect(list.body.data).toHaveLength(1);
    expect(list.body.meta.total).toBe(1);
    expect((await agent.get(`/api/stock-adjustments/${id}`)).body.data.reason).toBe('Monthly count');

    for (const role of ['MANAGER', 'SHOWROOM_STAFF'] as const) {
      const other = (await loginAs(role)).agent;
      expect((await other.get('/api/stock-adjustments')).status).toBe(403);
      expect((await other.post('/api/stock-adjustments').set(CSRF).set('Idempotency-Key', `adj-${role}`).send(body)).status).toBe(403);
    }
    expect((await request(testApp()).get('/api/stock-adjustments')).status).toBe(401);
  });
});
