import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

async function seed(agent: TestAgent): Promise<{ supplierId: string; cable: string; switchId: string }> {
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const metre = await agent.post('/api/units').set(CSRF).send({ name: 'Metre', shortName: 'm', allowDecimals: true });
  const piece = await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const base = { categoryId: category.body.data.id, buyPrice: '10', shopPrice: '12', wholesalePrice: '11', minStock: '0' };
  const cable = await agent.post('/api/products').set(CSRF).send({ ...base, code: 'CBL-1', name: 'Cable', unitId: metre.body.data.id });
  const sw = await agent.post('/api/products').set(CSRF).send({ ...base, code: 'SW-1', name: 'Switch', unitId: piece.body.data.id });
  const supplier = await agent.post('/api/suppliers').set(CSRF).send({ name: 'Walton Traders' });
  return { supplierId: String(supplier.body.data.id), cable: String(cable.body.data.id), switchId: String(sw.body.data.id) };
}

let keySeq = 0;
const key = () => `test-key-${String(++keySeq).padStart(4, '0')}`;

describe('FR-A3-02…04 purchases API', () => {
  it('records, receives later, prints and voids a purchase; roles and the Idempotency-Key are enforced', async () => {
    const { agent } = await loginAs('ADMIN');
    const { supplierId, cable, switchId } = await seed(agent);
    const body = {
      supplierId,
      date: '2026-12-03',
      supplierInvoiceNo: 'SI-889',
      items: [
        { productId: cable, qty: '100', unitCost: '42.50', discount: '0' },
        { productId: switchId, qty: '10', unitCost: '100', discount: '50' },
      ],
      discount: '50',
      vatAmount: '0',
      otherCharges: '300',
      receiveNow: false,
      payment: { amount: '2000', method: 'CASH' },
    };

    expect((await agent.post('/api/purchases').set(CSRF).send(body)).body.error.code).toBe('VALIDATION_FAILED'); // no key
    expect((await agent.post('/api/purchases').set(CSRF).set('Idempotency-Key', key()).send({ ...body, payment: { amount: '99999', method: 'CASH' } })).status).toBe(400);
    expect((await agent.post('/api/purchases').set(CSRF).set('Idempotency-Key', key()).send({ ...body, items: [{ productId: switchId, qty: '1.5', unitCost: '1' }] })).status).toBe(400);

    const k = key();
    const created = await agent.post('/api/purchases').set(CSRF).set('Idempotency-Key', k).send(body);
    expect(created.status).toBe(201);
    // 4250 + 950 − 50 + 300 = 5450
    expect(created.body.data).toMatchObject({ purchaseNo: 'PUR-2026-000001', total: '5450.00', paymentStatus: 'PARTIAL', receiveStatus: 'PENDING' });
    const replay = await agent.post('/api/purchases').set(CSRF).set('Idempotency-Key', k).send(body);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect((await agent.get('/api/purchases')).body.meta.total).toBe(1);
    const id = String(created.body.data.id);

    const pending = await agent.get('/api/purchases/pending');
    expect(pending.body.data).toHaveLength(2);
    const cableItem = created.body.data.items.find((i: { product: { code: string } }) => i.product.code === 'CBL-1');
    const over = await agent.post(`/api/purchases/${id}/receipts`).set(CSRF).set('Idempotency-Key', key()).send({ date: '2026-12-04', lines: [{ itemId: cableItem.id, qty: '101' }] });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('OVER_DELIVERY');
    const got = await agent.post(`/api/purchases/${id}/receipts`).set(CSRF).set('Idempotency-Key', key()).send({ date: '2026-12-04', lines: [{ itemId: cableItem.id, qty: '60.5' }] });
    expect(got.status).toBe(201);
    expect(got.body.data.receiveStatus).toBe('PARTIAL');
    expect((await agent.get(`/api/products/${cable}`)).body.data.stockQty).toBe('60.500');

    const pdf = await agent.get(`/api/purchases/${id}/pdf`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const ledger = await agent.get(`/api/suppliers/${supplierId}/ledger`);
    expect(ledger.body.data.lines.map((l: { kind: string }) => l.kind)).toEqual(['PURCHASE', 'PAYMENT_OUT']);
    expect(ledger.body.data.closingBalance).toBe('3450.00');

    // Manager records but can't void; Staff only views.
    const { agent: manager } = await loginAs('MANAGER');
    expect((await manager.get('/api/purchases/pending')).status).toBe(200);
    expect((await manager.post(`/api/purchases/${id}/void`).set(CSRF).send({ reason: 'Not mine to void' })).status).toBe(403);
    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    expect((await staff.get('/api/purchases')).status).toBe(200);
    expect((await staff.get(`/api/purchases/${id}`)).status).toBe(200);
    expect((await staff.get('/api/purchases/pending')).status).toBe(403);
    expect((await staff.post('/api/purchases').set(CSRF).set('Idempotency-Key', key()).send(body)).status).toBe(403);
    expect((await staff.post(`/api/purchases/${id}/receipts`).set(CSRF).set('Idempotency-Key', key()).send({ date: '2026-12-04', lines: [{ itemId: cableItem.id, qty: '1' }] })).status).toBe(403);

    expect((await agent.post(`/api/purchases/${id}/void`).set(CSRF).send({ reason: 'x' })).status).toBe(400);
    const voided = await agent.post(`/api/purchases/${id}/void`).set(CSRF).send({ reason: 'Wrong supplier' });
    expect(voided.body.data).toMatchObject({ status: 'VOIDED', void: { reason: 'Wrong supplier' } });
    expect((await agent.get(`/api/products/${cable}`)).body.data.stockQty).toBe('0.000');
    expect((await agent.get(`/api/suppliers/${supplierId}`)).body.data.balance).toBe('-2000.00');
    expect((await agent.get('/api/purchases/pending')).body.data).toHaveLength(0);
  });
});
