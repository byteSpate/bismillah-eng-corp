import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { CustomerOrder } from '../src/modules/customer-orders/customer-order.model';
import { StoredFile } from '../src/modules/files/file.model';
import { StockMovement } from '../src/modules/stock/stock-movement.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

async function seed(agent: TestAgent): Promise<{ cable: string; switchId: string; customer: string }> {
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const metre = await agent.post('/api/units').set(CSRF).send({ name: 'Metre', shortName: 'm', allowDecimals: true });
  const piece = await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const base = { categoryId: category.body.data.id, minStock: '0' };
  const cable = await agent.post('/api/products').set(CSRF).send({ ...base, code: 'CBL-1', name: 'Cable 2.5 rm', unitId: metre.body.data.id });
  const sw = await agent.post('/api/products').set(CSRF).send({ ...base, code: 'SW-1', name: 'Switch', unitId: piece.body.data.id });
  const customer = await agent.post('/api/customers').set(CSRF).send({ name: 'Akij Steel Ltd', type: 'CORPORATE' });
  return { cable: String(cable.body.data.id), switchId: String(sw.body.data.id), customer: String(customer.body.data.id) };
}
const post = (agent: TestAgent, key: string, body: object) =>
  agent.post('/api/customer-orders').set(CSRF).set('Idempotency-Key', key).send(body);

describe('FR-B1-01…03 PO received and direct jobs', () => {
  it('records a customer PO with goods and service lines, numbers it JOB-YYYY-NNNNNN, and changes nothing in stock', async () => {
    const { agent } = await loginAs('ADMIN');
    const { cable, switchId, customer } = await seed(agent);
    const res = await post(agent, 'job-key-0001', {
      kind: 'PO',
      customerPoNo: 'AK/PO/778',
      poDate: '2026-12-10',
      customerId: customer,
      title: 'Factory wiring, shed 3',
      siteAddress: 'Tongi',
      deliveryDate: '2026-12-31',
      lines: [
        { lineType: 'GOODS', productId: cable, qty: '120.5', rate: '85' },
        { lineType: 'GOODS', productId: switchId, description: 'Switch, 2 gang', qty: '12', rate: '250.50' },
        { lineType: 'SERVICE', description: 'Electrical wiring, 3rd floor', unitLabel: 'job', qty: '1', rate: '15000' },
      ],
    });
    expect(res.status).toBe(201);
    const year = new Date().getFullYear();
    expect(res.body.data).toMatchObject({
      orderNo: `JOB-${String(year)}-000001`,
      kind: 'PO',
      customerPoNo: 'AK/PO/778',
      customer: { code: 'ECUS-000001', name: 'Akij Steel Ltd' },
      subtotal: '28248.50', // 120.5 × 85 + 12 × 250.50 + 15000
      state: 'RECEIVED',
      editable: true,
      attachments: [],
    });
    expect(res.body.data.lines).toEqual([
      expect.objectContaining({ lineType: 'GOODS', description: 'Cable 2.5 rm', unitLabel: 'm', qty: '120.500', amount: '10242.50', deliveredQty: '0.000', remainingQty: '120.500', product: expect.objectContaining({ code: 'CBL-1' }) }),
      expect.objectContaining({ description: 'Switch, 2 gang', unitLabel: 'pc', amount: '3006.00' }),
      expect.objectContaining({ lineType: 'SERVICE', product: null, unitLabel: 'job', remainingQty: '0.000', amount: '15000.00' }),
    ]);
    expect(await StockMovement.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments({ entity: 'CustomerOrder', action: 'CREATE' })).toBe(1);

  });

  it('a PO needs its number and date; a direct job drops them; a PO number is used once per customer', async () => {
    const { agent } = await loginAs('ADMIN');
    const { switchId, customer } = await seed(agent);
    const line = { lineType: 'GOODS', productId: switchId, qty: '1', rate: '10' };
    const noPo = await post(agent, 'job-key-0002', { kind: 'PO', customerId: customer, title: 'X', lines: [line] });
    expect(noPo.status).toBe(400);
    expect(noPo.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual(['customerPoNo', 'poDate']);

    const direct = await post(agent, 'job-key-0003', { kind: 'DIRECT', customerPoNo: 'ignored', poDate: '2026-12-01', customerId: customer, title: 'Spoken order', lines: [line] });
    expect(direct.body.data).toMatchObject({ kind: 'DIRECT', customerPoNo: null, poDate: null });

    const first = await post(agent, 'job-key-0004', { kind: 'PO', customerPoNo: 'P-1', poDate: '2026-12-01', customerId: customer, title: 'A', lines: [line] });
    expect(first.status).toBe(201);
    const dup = await post(agent, 'job-key-0005', { kind: 'PO', customerPoNo: 'P-1', poDate: '2026-12-02', customerId: customer, title: 'B', lines: [line] });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatchObject({ code: 'DUPLICATE', details: [{ path: 'customerPoNo' }] });
    const other = await agent.post('/api/customers').set(CSRF).send({ name: 'Summit', type: 'CORPORATE' });
    expect((await post(agent, 'job-key-0006', { kind: 'PO', customerPoNo: 'P-1', poDate: '2026-12-02', customerId: other.body.data.id, title: 'C', lines: [line] })).status).toBe(201);
  });

  it('rejects bad lines: no product, inactive product, half a piece, a service without a description, an inactive customer', async () => {
    const { agent } = await loginAs('ADMIN');
    const { switchId, customer } = await seed(agent);
    const send = (key: string, lines: object[], customerId = customer) => post(agent, key, { kind: 'DIRECT', customerId, title: 'T', lines });
    const pathOf = (r: { body: { error: { details: { path: string }[] } } }) => r.body.error.details[0]?.path;

    expect(pathOf(await send('job-key-0010', [{ lineType: 'GOODS', qty: '1', rate: '1' }]))).toBe('lines.0.productId');
    expect(pathOf(await send('job-key-0011', [{ lineType: 'SERVICE', unitLabel: 'job', qty: '1', rate: '1' }]))).toBe('lines.0.description');
    expect(pathOf(await send('job-key-0012', [{ lineType: 'GOODS', productId: switchId, qty: '1.5', rate: '1' }]))).toBe('lines.0.qty');
    await agent.patch(`/api/products/${switchId}`).set(CSRF).send({ isActive: false });
    expect(pathOf(await send('job-key-0013', [{ lineType: 'GOODS', productId: switchId, qty: '1', rate: '1' }]))).toBe('lines.0.productId');
    await agent.patch(`/api/customers/${customer}`).set(CSRF).send({ isActive: false });
    expect(pathOf(await send('job-key-0014', [{ lineType: 'SERVICE', description: 'S', unitLabel: 'job', qty: '1', rate: '1' }]))).toBe('customerId');
    expect(await CustomerOrder.countDocuments()).toBe(0);
  });

  it('is edited freely until something is delivered or invoiced, then only the note changes', async () => {
    const { agent } = await loginAs('ADMIN');
    const { cable, customer } = await seed(agent);
    const created = await post(agent, 'job-key-0020', { kind: 'DIRECT', customerId: customer, title: 'Old', lines: [{ lineType: 'GOODS', productId: cable, qty: '10', rate: '5' }] });
    const id = String(created.body.data.id);

    const edited = await agent.patch(`/api/customer-orders/${id}`).set(CSRF).send({
      kind: 'PO',
      customerPoNo: 'NEW-1',
      poDate: '2026-12-12',
      title: 'New title',
      lines: [{ lineType: 'GOODS', productId: cable, qty: '20', rate: '5' }],
    });
    expect(edited.status).toBe(200);
    expect(edited.body.data).toMatchObject({ kind: 'PO', customerPoNo: 'NEW-1', title: 'New title', subtotal: '100.00' });
    expect((await agent.patch(`/api/customer-orders/${id}`).set(CSRF).send({ kind: 'PO', customerPoNo: '' })).status).toBe(400);

    // A challan (built next) sets deliveredQty; simulate one.
    await CustomerOrder.updateOne({ _id: id }, { $set: { 'lines.0.deliveredQty': 5000, state: 'PARTLY_DELIVERED' } });
    const blocked = await agent.patch(`/api/customer-orders/${id}`).set(CSRF).send({ title: 'Again' });
    expect(blocked.status).toBe(422);
    const note = await agent.patch(`/api/customer-orders/${id}`).set(CSRF).send({ note: 'Second lot next week' });
    expect(note.body.data).toMatchObject({ note: 'Second lot next week', editable: false, lines: [expect.objectContaining({ deliveredQty: '5.000', remainingQty: '15.000' })] });
  });

  it('lists newest first with search and filters, and prints the PO summary', async () => {
    const { agent } = await loginAs('ADMIN');
    const { switchId, customer } = await seed(agent);
    const line = [{ lineType: 'GOODS', productId: switchId, qty: '2', rate: '10' }];
    await post(agent, 'job-key-0030', { kind: 'PO', customerPoNo: 'AK-55', poDate: '2026-12-01', customerId: customer, title: 'Shed 3 wiring', lines: line });
    const second = await post(agent, 'job-key-0031', { kind: 'DIRECT', customerId: customer, title: 'Panel repair', lines: line });

    const all = await agent.get('/api/customer-orders');
    expect(all.body.meta.total).toBe(2);
    expect(all.body.data[0].title).toBe('Panel repair');
    expect((await agent.get('/api/customer-orders?q=ak-5')).body.data.map((o: { title: string }) => o.title)).toEqual(['Shed 3 wiring']);
    expect((await agent.get('/api/customer-orders?q=repair')).body.data).toHaveLength(1);
    expect((await agent.get('/api/customer-orders?kind=DIRECT')).body.data).toHaveLength(1);
    expect((await agent.get(`/api/customer-orders?customerId=${customer}&state=RECEIVED`)).body.data).toHaveLength(2);

    const pdf = await agent.get(`/api/customer-orders/${String(second.body.data.id)}/pdf`).buffer(true).responseType('blob');
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const body: unknown = pdf.body;
    if (!Buffer.isBuffer(body)) throw new Error('no file');
    expect(body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it("keeps the customer's PO file: pdf/jpg/png only, read back through /files/:id by Admin only", async () => {
    const { agent } = await loginAs('ADMIN');
    const { switchId, customer } = await seed(agent);
    const created = await post(agent, 'job-key-0040', { kind: 'PO', customerPoNo: 'F-1', poDate: '2026-12-01', customerId: customer, title: 'T', lines: [{ lineType: 'GOODS', productId: switchId, qty: '1', rate: '1' }] });
    const id = String(created.body.data.id);
    const bytes = Buffer.from('%PDF-1.4 customer po');

    const up = await agent.post(`/api/customer-orders/${id}/attachments`).set(CSRF).attach('file', bytes, 'Akij PO 778.pdf');
    expect(up.status).toBe(201);
    expect(up.body.data.attachments).toEqual([expect.objectContaining({ originalName: 'Akij PO 778.pdf', mimeType: 'application/pdf', size: bytes.length })]);
    const fileId = String(up.body.data.attachments[0].id);
    expect((await StoredFile.findById(fileId).lean())?.storedName).toMatch(/^[a-f0-9]{32}\.pdf$/);

    const read = await agent.get(`/api/files/${fileId}`).buffer(true).responseType('blob');
    expect(read.status).toBe(200);
    expect(read.headers['content-type']).toBe('application/pdf');
    const body: unknown = read.body;
    if (!Buffer.isBuffer(body)) throw new Error('no file');
    expect(body.equals(bytes)).toBe(true);

    expect((await agent.post(`/api/customer-orders/${id}/attachments`).set(CSRF).attach('file', Buffer.from('MZ'), 'po.exe')).status).toBe(400);

    const { agent: manager } = await loginAs('MANAGER');
    expect((await manager.get(`/api/files/${fileId}`)).status).toBe(403);
    expect((await manager.get('/api/customer-orders')).status).toBe(403);
    const { agent: employee } = await loginAs('EMPLOYEE');
    expect((await employee.post(`/api/customer-orders/${id}/attachments`).set(CSRF).attach('file', bytes, 'x.pdf')).status).toBe(403);
  });
});
