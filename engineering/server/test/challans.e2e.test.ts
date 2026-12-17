import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { Challan } from '../src/modules/challans/challan.model';
import { CustomerOrder } from '../src/modules/customer-orders/customer-order.model';
import { Product } from '../src/modules/products/product.model';
import { StockMovement } from '../src/modules/stock/stock-movement.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

interface Setup {
  cable: string;
  switchId: string;
  order: string;
  lines: { cable: string; switch: string; service: string };
}

/** Cable (metres, avg ৳80) and Switch (pieces, avg ৳100) in stock, and an order for 120.5 m, 12 pcs and one service. */
async function setup(agent: TestAgent, stock = { cable: '200', sw: '20' }): Promise<Setup> {
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const metre = await agent.post('/api/units').set(CSRF).send({ name: 'Metre', shortName: 'm', allowDecimals: true });
  const piece = await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const base = { categoryId: category.body.data.id, minStock: '0' };
  const cable = String((await agent.post('/api/products').set(CSRF).send({ ...base, code: 'CBL-1', name: 'Cable', unitId: metre.body.data.id })).body.data.id);
  const switchId = String((await agent.post('/api/products').set(CSRF).send({ ...base, code: 'SW-1', name: 'Switch', unitId: piece.body.data.id })).body.data.id);
  await agent
    .post('/api/stock-receipts')
    .set(CSRF)
    .set('Idempotency-Key', 'rcv-key-setup')
    .send({ date: '2026-12-01', lines: [{ productId: cable, qty: stock.cable, unitCost: '80' }, { productId: switchId, qty: stock.sw, unitCost: '100' }] });
  const customer = await agent.post('/api/customers').set(CSRF).send({ name: 'Akij Steel Ltd', type: 'CORPORATE' });
  const order = await agent
    .post('/api/customer-orders')
    .set(CSRF)
    .set('Idempotency-Key', 'job-key-setup')
    .send({
      kind: 'PO',
      customerPoNo: 'AK-1',
      poDate: '2026-12-01',
      customerId: customer.body.data.id,
      title: 'Shed 3 wiring',
      lines: [
        { lineType: 'GOODS', productId: cable, qty: '120.5', rate: '95' },
        { lineType: 'GOODS', productId: switchId, qty: '12', rate: '250' },
        { lineType: 'SERVICE', description: 'Wiring work', unitLabel: 'job', qty: '1', rate: '15000' },
      ],
    });
  const [l0, l1, l2] = order.body.data.lines as { id: string }[];
  if (!l0 || !l1 || !l2) throw new Error('order not saved');
  return { cable, switchId, order: String(order.body.data.id), lines: { cable: l0.id, switch: l1.id, service: l2.id } };
}
const challan = (agent: TestAgent, key: string, body: object) => agent.post('/api/challans').set(CSRF).set('Idempotency-Key', key).send(body);
const stockOf = async (id: string) => (await Product.findById(id).lean())?.stockQty;

describe('FR-B1-04 challans take Engineering stock against the order', () => {
  it('delivers part, then the rest: stock goes out at average cost and the order moves to Delivered', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);

    const first = await challan(agent, 'ch-key-0001', {
      orderId: s.order,
      date: '2026-12-16',
      deliveryAddress: 'Tongi, shed 3',
      receivedByName: 'Karim',
      vehicleNo: 'DM-TA 11-2233',
      lines: [
        { orderLineId: s.lines.cable, qty: '50.5' },
        { orderLineId: s.lines.switch, qty: '12' },
      ],
    });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      challanNo: 'CH-2026-000001',
      order: { orderNo: expect.stringMatching(/^JOB-/), customerPoNo: 'AK-1' },
      customer: { name: 'Akij Steel Ltd' },
      lineCount: 2,
      invoiced: false,
      status: 'ACTIVE',
      costValue: '5240.00', // 50.5 × 80 + 12 × 100
    });
    expect(first.body.data.lines).toEqual([
      expect.objectContaining({ description: 'Cable', unitLabel: 'm', qty: '50.500', unitCost: '80.0000', value: '4040.00' }),
      expect.objectContaining({ description: 'Switch', unitLabel: 'pc', qty: '12.000', value: '1200.00' }),
    ]);
    expect(await stockOf(s.cable)).toBe(149_500);
    expect(await stockOf(s.switchId)).toBe(8_000);
    expect(await StockMovement.countDocuments({ type: 'CHALLAN_OUT', 'ref.no': 'CH-2026-000001' })).toBe(2);

    const order = await agent.get(`/api/customer-orders/${s.order}`);
    expect(order.body.data).toMatchObject({ state: 'PARTLY_DELIVERED', editable: false });
    expect(order.body.data.lines[0]).toMatchObject({ deliveredQty: '50.500', remainingQty: '70.000' });

    const rest = await challan(agent, 'ch-key-0002', { orderId: s.order, date: '2026-12-17', lines: [{ orderLineId: s.lines.cable, qty: '70' }] });
    expect(rest.body.data.challanNo).toBe('CH-2026-000002');
    expect((await agent.get(`/api/customer-orders/${s.order}`)).body.data.state).toBe('DELIVERED');

    const list = await agent.get(`/api/challans?orderId=${s.order}`);
    expect(list.body.data.map((c: { challanNo: string }) => c.challanNo)).toEqual(['CH-2026-000002', 'CH-2026-000001']);
    expect((await agent.get('/api/challans?q=ch-2026-000001')).body.meta.total).toBe(1);
    expect(await AuditLog.countDocuments({ entity: 'Challan', action: 'CREATE' })).toBe(2);

    const pdf = await agent.get(`/api/challans/${String(first.body.data.id)}/pdf`).buffer(true).responseType('blob');
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const body: unknown = pdf.body;
    if (!Buffer.isBuffer(body)) throw new Error('no file');
    expect(body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('blocks more than the remaining quantity (OVER_DELIVERY) and short stock (INSUFFICIENT_STOCK), saving nothing', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent, { cable: '200', sw: '5' });

    const over = await challan(agent, 'ch-key-0010', { orderId: s.order, date: '2026-12-16', lines: [{ orderLineId: s.lines.cable, qty: '121' }] });
    expect(over.status).toBe(409);
    expect(over.body.error).toMatchObject({ code: 'OVER_DELIVERY', details: [{ path: 'lines.0.qty', message: 'Only 120.500 m left to deliver.' }] });

    const short = await challan(agent, 'ch-key-0011', {
      orderId: s.order,
      date: '2026-12-16',
      lines: [
        { orderLineId: s.lines.cable, qty: '10' },
        { orderLineId: s.lines.switch, qty: '6' },
      ],
    });
    expect(short.status).toBe(409);
    expect(short.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', details: [{ productId: s.switchId, available: '5.000', requested: '6.000' }] });

    expect(await Challan.countDocuments()).toBe(0);
    expect(await StockMovement.countDocuments({ type: 'CHALLAN_OUT' })).toBe(0);
    expect(await stockOf(s.cable)).toBe(200_000);
    expect((await CustomerOrder.findById(s.order).lean())?.lines[0]?.deliveredQty).toBe(0);
  });

  it('refuses a service line, half a piece, a line from another order, and a line twice', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const send = (key: string, lines: object[]) => challan(agent, key, { orderId: s.order, date: '2026-12-16', lines });
    const pathOf = (r: { body: { error: { code: string; details?: { path: string }[] } } }) => r.body.error.details?.[0]?.path ?? r.body.error.code;

    expect(pathOf(await send('ch-key-0020', [{ orderLineId: s.lines.service, qty: '1' }]))).toBe('lines.0.orderLineId');
    expect(pathOf(await send('ch-key-0021', [{ orderLineId: s.lines.switch, qty: '1.5' }]))).toBe('lines.0.qty');
    expect(pathOf(await send('ch-key-0022', [{ orderLineId: s.order, qty: '1' }]))).toBe('lines.0.orderLineId');
    expect((await send('ch-key-0023', [{ orderLineId: s.lines.switch, qty: '1' }, { orderLineId: s.lines.switch, qty: '1' }])).status).toBe(400);
    expect(await Challan.countDocuments()).toBe(0);
  });

  it('a void puts the goods back and takes the delivery off the order; not twice, not once invoiced', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const made = await challan(agent, 'ch-key-0030', { orderId: s.order, date: '2026-12-16', lines: [{ orderLineId: s.lines.switch, qty: '4' }] });
    const id = String(made.body.data.id);
    expect(await stockOf(s.switchId)).toBe(16_000);

    const voided = await agent.post(`/api/challans/${id}/void`).set(CSRF).send({ reason: 'Wrong site' });
    expect(voided.status).toBe(200);
    expect(voided.body.data).toMatchObject({ status: 'VOIDED', void: { reason: 'Wrong site' } });
    expect(await stockOf(s.switchId)).toBe(20_000);
    expect(await StockMovement.countDocuments({ type: 'VOID_REVERSAL', 'ref.id': made.body.data.id })).toBe(1);
    const order = (await agent.get(`/api/customer-orders/${s.order}`)).body.data;
    expect(order).toMatchObject({ state: 'RECEIVED', editable: true });
    expect((await agent.post(`/api/challans/${id}/void`).set(CSRF).send({ reason: 'Again' })).status).toBe(422);
    expect((await agent.get('/api/challans?status=VOIDED')).body.meta.total).toBe(1);

    // An invoice (built next) sets `invoice`; simulate one.
    const second = await challan(agent, 'ch-key-0031', { orderId: s.order, date: '2026-12-16', lines: [{ orderLineId: s.lines.switch, qty: '2' }] });
    await Challan.updateOne({ _id: second.body.data.id }, { $set: { invoice: second.body.data.id } });
    const blocked = await agent.post(`/api/challans/${String(second.body.data.id)}/void`).set(CSRF).send({ reason: 'Wrong site' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.message).toBe('This challan is on an invoice. Void the invoice first.');
    expect(await stockOf(s.switchId)).toBe(18_000);
  });

  it('SC-2 two challans racing for the last stock: one is saved, the other is refused, stock never goes below zero', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent, { cable: '200', sw: '10' });
    const body = { orderId: s.order, date: '2026-12-16', lines: [{ orderLineId: s.lines.switch, qty: '6' }] };
    const results = await Promise.all([challan(agent, 'ch-key-0040', body), challan(agent, 'ch-key-0041', body)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await stockOf(s.switchId)).toBe(4_000);
    expect((await CustomerOrder.findById(s.order).lean())?.lines[1]?.deliveredQty).toBe(6_000);
  });

  it('is Admin only', async () => {
    const { agent: manager } = await loginAs('MANAGER');
    expect((await manager.get('/api/challans')).status).toBe(403);
    expect((await manager.post('/api/challans').set(CSRF).set('Idempotency-Key', 'ch-key-0050').send({})).status).toBe(403);
  });
});
