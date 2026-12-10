import ExcelJS from 'exceljs';
import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { OPENING_COLUMNS } from '@shared/schemas/opening';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

async function xlsx(rows: (string | number)[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet');
  ws.addRow(Object.values(OPENING_COLUMNS));
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const upload = async (agent: TestAgent, file: Buffer, commit = false) =>
  agent.post(`/api/opening/stock-lines/import${commit ? '?commit=true' : ''}`).set(CSRF).attach('file', file, 'opening.xlsx');

async function seedProducts(agent: TestAgent): Promise<{ cable: string; switchId: string }> {
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const metre = await agent.post('/api/units').set(CSRF).send({ name: 'Metre', shortName: 'm', allowDecimals: true });
  const piece = await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const base = { categoryId: category.body.data.id, buyPrice: '10', shopPrice: '12', wholesalePrice: '11', minStock: '0' };
  const cable = await agent.post('/api/products').set(CSRF).send({ ...base, code: 'CBL-1', name: 'Cable', unitId: metre.body.data.id });
  const sw = await agent.post('/api/products').set(CSRF).send({ ...base, code: 'SW-1', name: 'Switch', unitId: piece.body.data.id });
  return { cable: String(cable.body.data.id), switchId: String(sw.body.data.id) };
}

describe('FR-A2-01…03 opening balance API', () => {
  it('Admin enters, imports, locks and then changes with a reason; nobody else may', async () => {
    const { agent } = await loginAs('ADMIN');
    const { cable, switchId } = await seedProducts(agent);

    expect((await agent.get('/api/opening')).body.data).toMatchObject({ status: 'DRAFT', stockLines: 0 });
    expect((await agent.put('/api/opening').set(CSRF).send({ asOfDate: '2026-12-01' })).body.data.asOfDate).toBe('2026-12-01');
    const put = await agent.put('/api/opening/stock-lines').set(CSRF).send({ lines: [{ productId: cable, qty: '25.5', unitCost: '8' }] });
    expect(put.status).toBe(200);
    expect((await agent.put('/api/opening/stock-lines').set(CSRF).send({ lines: [{ productId: switchId, qty: '1.5', unitCost: '1' }] })).status).toBe(400);
    expect(
      (await agent.put('/api/opening/stock-lines').set(CSRF).send({ lines: [{ productId: cable, qty: '1', unitCost: '1' }, { productId: cable, qty: '2', unitCost: '1' }] })).status,
    ).toBe(400);

    // Import: a code twice and an unknown code are row errors; a dry run saves nothing.
    const bad = await upload(agent, await xlsx([['SW-1', 10, 150], ['sw-1', 2, 150], ['NOPE', 1, 1]]));
    expect(bad.body.data.errors.map((e: { row: number }) => e.row)).toEqual([3, 4]);
    const dry = await upload(agent, await xlsx([['SW-1', 10, '1,500.50']]));
    expect(dry.body.data).toMatchObject({ committed: false, toCreate: 1, toUpdate: 0, errors: [] });
    expect((await agent.get('/api/opening')).body.data.stockLines).toBe(1);
    const done = await upload(agent, await xlsx([['SW-1', 10, '1,500.50'], ['CBL-1', 30, 8]]), true);
    expect(done.body.data).toMatchObject({ committed: true, toCreate: 1, toUpdate: 1 });
    const lines = await agent.get('/api/opening/stock-lines');
    expect(lines.body.meta.total).toBe(2);
    expect(lines.body.data[0]).toMatchObject({ product: { code: 'CBL-1' }, qty: '30.000', value: '240.00' });
    const exported = await agent.get('/api/opening/stock-lines/export');
    expect(exported.headers['content-type']).toContain('spreadsheetml');

    // Lock
    const locked = await agent.post('/api/opening/lock').set(CSRF);
    expect(locked.body.data).toMatchObject({ status: 'LOCKED', stockValue: '15245.00' });
    expect((await agent.post('/api/opening/lock').set(CSRF)).body.error.code).toBe('OPENING_LOCKED');
    expect((await agent.put('/api/opening/stock-lines').set(CSRF).send({ lines: [{ productId: cable, qty: '1', unitCost: '1' }] })).status).toBe(409);
    expect((await upload(agent, await xlsx([['SW-1', 1, 1]]))).body.error.code).toBe('OPENING_LOCKED');
    const product = await agent.get(`/api/products/${switchId}`);
    expect(product.body.data.stockQty).toBe('10.000');

    // A change after lock needs a reason
    expect((await agent.post('/api/opening/changes').set(CSRF).send({ target: 'STOCK', productId: switchId, qty: '12', unitCost: '1500.50' })).status).toBe(400);
    const changed = await agent.post('/api/opening/changes').set(CSRF).send({ target: 'STOCK', productId: switchId, qty: '12', unitCost: '1500.50', reason: 'Found a box in the store' });
    expect(changed.status).toBe(200);
    expect((await agent.get(`/api/products/${switchId}`)).body.data.stockQty).toBe('12.000');

    // Parties' opening dues are frozen after lock
    const customer = await agent.post('/api/customers').set(CSRF).send({ name: 'Rahim', type: 'RETAIL', phone: '01711000009', openingDue: '100' });
    expect(customer.body.error.code).toBe('OPENING_LOCKED');
    const plain = await agent.post('/api/customers').set(CSRF).send({ name: 'Rahim', type: 'RETAIL', phone: '01711000009' });
    expect(plain.status).toBe(201);
    const due = await agent.post('/api/opening/changes').set(CSRF).send({ target: 'CUSTOMER', customerId: plain.body.data.id, amount: '100', reason: 'Old khata' });
    expect(due.body.data.customerDues).toBe('100.00');
    expect((await agent.get(`/api/customers/${String(plain.body.data.id)}`)).body.data.balance).toBe('100.00');

    for (const role of ['MANAGER', 'SHOWROOM_STAFF'] as const) {
      const { agent: other } = await loginAs(role);
      expect((await other.get('/api/opening')).status).toBe(403);
      expect((await other.post('/api/opening/changes').set(CSRF).send({ target: 'CUSTOMER', customerId: plain.body.data.id, amount: '1', reason: 'Not allowed' })).status).toBe(403);
    }
  });
});
