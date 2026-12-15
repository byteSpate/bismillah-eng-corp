import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { StockMovement } from '../src/modules/stock/stock-movement.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

async function products(agent: TestAgent): Promise<{ cable: string; switchId: string }> {
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const metre = await agent.post('/api/units').set(CSRF).send({ name: 'Metre', shortName: 'm', allowDecimals: true });
  const piece = await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const base = { categoryId: category.body.data.id, minStock: '0' };
  const cable = await agent.post('/api/products').set(CSRF).send({ ...base, code: 'CBL-1', name: 'Cable', unitId: metre.body.data.id });
  const sw = await agent.post('/api/products').set(CSRF).send({ ...base, code: 'SW-1', name: 'Switch', unitId: piece.body.data.id });
  return { cable: String(cable.body.data.id), switchId: String(sw.body.data.id) };
}
const receive = (agent: TestAgent, key: string, body: object) =>
  agent.post('/api/stock-receipts').set(CSRF).set('Idempotency-Key', key).send(body);

describe('FR-B8-03 stock receipts', () => {
  it('a receipt adds stock at its cost, moves the average, numbers itself and prints', async () => {
    const { agent } = await loginAs('ADMIN');
    const { cable, switchId } = await products(agent);

    const first = await receive(agent, 'rcv-key-0001', { date: '2026-12-14', note: 'From BRB', lines: [{ productId: switchId, qty: '10', unitCost: '100' }] });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      receiptNo: 'RCV-2026-000001',
      date: '2026-12-14',
      note: 'From BRB',
      lineCount: 1,
      value: '1000.00',
      status: 'ACTIVE',
      lines: [{ product: { code: 'SW-1' }, qty: '10.000', unitCost: '100.0000', value: '1000.00' }],
      void: null,
    });
    const again = await receive(agent, 'rcv-key-0001', { date: '2026-12-14', note: 'From BRB', lines: [{ productId: switchId, qty: '10', unitCost: '100' }] });
    expect(again.body.data.id).toBe(first.body.data.id); // same key, same receipt

    const second = await receive(agent, 'rcv-key-0002', { date: '2026-12-15', lines: [{ productId: switchId, qty: '10', unitCost: '130' }, { productId: cable, qty: '25.5', unitCost: '8' }] });
    expect(second.body.data.receiptNo).toBe('RCV-2026-000002');
    expect((await agent.get(`/api/products/${switchId}`)).body.data).toMatchObject({ stockQty: '20.000', avgCost: '115.0000' });
    expect(await StockMovement.countDocuments({ type: 'RECEIPT_IN' })).toBe(3);
    const history = await agent.get(`/api/products/${switchId}/movements`);
    expect(history.body.data[0]).toMatchObject({ type: 'RECEIPT_IN', ref: { no: 'RCV-2026-000002' }, balanceAfter: '20.000' });

    const list = await agent.get('/api/stock-receipts?q=rcv-2026-00000');
    expect(list.body.meta.total).toBe(2);
    expect(list.body.data[0]).toMatchObject({ receiptNo: 'RCV-2026-000002', lineCount: 2, value: '1504.00' });

    const pdf = await agent.get(`/api/stock-receipts/${String(first.body.data.id)}/pdf`).buffer(true);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(String(pdf.headers['content-disposition'])).toContain('RCV-2026-000001.pdf');
  });

  it('rejects bad lines: zero qty, part of a whole unit, a product twice', async () => {
    const { agent } = await loginAs('ADMIN');
    const { switchId } = await products(agent);
    const bad = async (key: string, lines: object[]): Promise<{ code: string; details: { path: string }[] }> => {
      const res = await receive(agent, key, { date: '2026-12-14', lines });
      const error: { code: string; details: { path: string }[] } = res.body.error;
      return error;
    };
    expect((await bad('rcv-bad-0001', [{ productId: switchId, qty: '0', unitCost: '1' }])).code).toBe('VALIDATION_FAILED');
    expect((await bad('rcv-bad-0002', [{ productId: switchId, qty: '1.5', unitCost: '1' }])).details[0]?.path).toBe('lines.0.qty');
    expect(
      (await bad('rcv-bad-0003', [{ productId: switchId, qty: '1', unitCost: '1' }, { productId: switchId, qty: '2', unitCost: '1' }])).code,
    ).toBe('VALIDATION_FAILED');
    expect((await agent.get('/api/stock-receipts')).body.meta.total).toBe(0);
  });

  it('a void takes the goods back out once; it is blocked when they have gone out', async () => {
    const { agent } = await loginAs('ADMIN');
    const { switchId } = await products(agent);
    const r1 = await receive(agent, 'rcv-void-0001', { date: '2026-12-14', lines: [{ productId: switchId, qty: '5', unitCost: '10' }] });
    const id1 = String(r1.body.data.id);

    expect((await agent.post(`/api/stock-receipts/${id1}/void`).set(CSRF).send({ reason: '' })).status).toBe(400);
    const voided = await agent.post(`/api/stock-receipts/${id1}/void`).set(CSRF).send({ reason: 'Entered twice' });
    expect(voided.status).toBe(200);
    expect(voided.body.data).toMatchObject({ status: 'VOIDED', void: { reason: 'Entered twice' } });
    expect((await agent.get(`/api/products/${switchId}`)).body.data.stockQty).toBe('0.000');
    expect((await agent.post(`/api/stock-receipts/${id1}/void`).set(CSRF).send({ reason: 'Again' })).status).toBe(422);
    expect(await AuditLog.countDocuments({ entity: 'StockReceipt', action: 'VOID' })).toBe(1);

    // The goods have gone out (a count took them down): the void is refused and nothing changes.
    const r2 = await receive(agent, 'rcv-void-0002', { date: '2026-12-14', lines: [{ productId: switchId, qty: '5', unitCost: '10' }] });
    await agent.post('/api/stock-adjustments').set(CSRF).set('Idempotency-Key', 'adj-void-0001').send({ date: '2026-12-15', reason: 'Monthly count', lines: [{ productId: switchId, countedQty: '2' }] });
    const blocked = await agent.post(`/api/stock-receipts/${String(r2.body.data.id)}/void`).set(CSRF).send({ reason: 'Wrong supplier' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', message: 'Stock from this receipt has already gone out; adjust instead.' });
    expect((await agent.get(`/api/stock-receipts/${String(r2.body.data.id)}`)).body.data.status).toBe('ACTIVE');
    expect((await agent.get(`/api/products/${switchId}`)).body.data.stockQty).toBe('2.000');
  });

  it('only Admin works with receipts', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { switchId } = await products(admin);
    for (const role of ['MANAGER', 'EMPLOYEE'] as const) {
      const { agent } = await loginAs(role);
      expect((await agent.get('/api/stock-receipts')).status).toBe(403);
      expect((await receive(agent, `rcv-${role}-0001`, { date: '2026-12-14', lines: [{ productId: switchId, qty: '1', unitCost: '1' }] })).status).toBe(403);
    }
  });
});
