import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { Challan } from '../src/modules/challans/challan.model';
import { Customer } from '../src/modules/customers/customer.model';
import { EngInvoice } from '../src/modules/eng-invoices/eng-invoice.model';
import { LedgerEntry } from '../src/modules/ledger/ledger-entry.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

interface Setup {
  order: string;
  customer: string;
  lines: { cable: string; switch: string; service: string };
  challans: string[];
}

/** An order (120.5 m cable at ৳95, 12 switches at ৳250, wiring work 2 jobs at ৳15,000) with two challans. */
async function setup(agent: TestAgent): Promise<Setup> {
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const metre = await agent.post('/api/units').set(CSRF).send({ name: 'Metre', shortName: 'm', allowDecimals: true });
  const piece = await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const base = { categoryId: category.body.data.id, minStock: '0' };
  const cable = String((await agent.post('/api/products').set(CSRF).send({ ...base, code: 'CBL-1', name: 'Cable', unitId: metre.body.data.id })).body.data.id);
  const sw = String((await agent.post('/api/products').set(CSRF).send({ ...base, code: 'SW-1', name: 'Switch', unitId: piece.body.data.id })).body.data.id);
  await agent
    .post('/api/stock-receipts')
    .set(CSRF)
    .set('Idempotency-Key', 'rcv-key-setup')
    .send({ date: '2026-12-01', lines: [{ productId: cable, qty: '500', unitCost: '80' }, { productId: sw, qty: '50', unitCost: '100' }] });
  const customer = String((await agent.post('/api/customers').set(CSRF).send({ name: 'Akij Steel Ltd', type: 'CORPORATE' })).body.data.id);
  const order = await agent
    .post('/api/customer-orders')
    .set(CSRF)
    .set('Idempotency-Key', 'job-key-setup')
    .send({
      kind: 'PO',
      customerPoNo: 'AK-1',
      poDate: '2026-12-01',
      customerId: customer,
      title: 'Shed 3 wiring',
      lines: [
        { lineType: 'GOODS', productId: cable, qty: '120.5', rate: '95' },
        { lineType: 'GOODS', productId: sw, qty: '12', rate: '250' },
        { lineType: 'SERVICE', description: 'Wiring work', unitLabel: 'job', qty: '2', rate: '15000' },
      ],
    });
  const [l0, l1, l2] = order.body.data.lines as { id: string }[];
  if (!l0 || !l1 || !l2) throw new Error('order not saved');
  const orderId = String(order.body.data.id);
  const ch = (key: string, lines: object[]) => agent.post('/api/challans').set(CSRF).set('Idempotency-Key', key).send({ orderId, date: '2026-12-10', lines });
  const c1 = await ch('ch-key-setup1', [
    { orderLineId: l0.id, qty: '100' },
    { orderLineId: l1.id, qty: '12' },
  ]);
  const c2 = await ch('ch-key-setup2', [{ orderLineId: l0.id, qty: '20.5' }]);
  return { order: orderId, customer, lines: { cable: l0.id, switch: l1.id, service: l2.id }, challans: [String(c1.body.data.id), String(c2.body.data.id)] };
}
const invoice = (agent: TestAgent, key: string, body: object) => agent.post('/api/eng-invoices').set(CSRF).set('Idempotency-Key', key).send(body);
const balanceOf = async (id: string) => (await Customer.findById(id).lean())?.balance;

describe('FR-B1-05 Engineering invoices from challans and service lines, with VAT', () => {
  it('bills one challan and part of the service, posts to the ledger; the rest makes the order Invoiced', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);

    const first = await invoice(agent, 'inv-key-0001', {
      orderId: s.order,
      date: '2026-12-15',
      dueDate: '2027-01-15',
      challanIds: [s.challans[0]],
      serviceLines: [{ orderLineId: s.lines.service, description: 'Wiring work, phase 1', unitLabel: 'job', qty: '1', rate: '15000' }],
      discount: '500',
      vatRate: '15',
    });
    expect(first.status).toBe(201);
    // 100 × 95 + 12 × 250 + 15,000 = 27,500; − 500 = 27,000; VAT 15% = 4,050; total 31,050
    expect(first.body.data).toMatchObject({
      invoiceNo: 'INV-2026-000001',
      order: { customerPoNo: 'AK-1' },
      subtotal: '27500.00',
      discount: '500.00',
      vatRate: '15',
      vatAmount: '4050.00',
      total: '31050.00',
      paidAmount: '0.00',
      due: '31050.00',
      paymentStatus: 'DUE',
      challans: [{ challanNo: 'CH-2026-000001' }],
    });
    expect(first.body.data.lines).toEqual([
      expect.objectContaining({ lineType: 'GOODS', description: 'Cable', qty: '100.000', rate: '95.00', amount: '9500.00', challan: expect.objectContaining({ challanNo: 'CH-2026-000001' }) }),
      expect.objectContaining({ lineType: 'GOODS', description: 'Switch', amount: '3000.00' }),
      expect.objectContaining({ lineType: 'SERVICE', description: 'Wiring work, phase 1', challan: null, amount: '15000.00' }),
    ]);
    expect(await balanceOf(s.customer)).toBe(3_105_000);
    expect(await LedgerEntry.countDocuments({ kind: 'ENG_INVOICE', debit: 3_105_000, 'ref.no': 'INV-2026-000001' })).toBe(1);
    expect((await Challan.findById(s.challans[0]).lean())?.invoice).not.toBeNull();
    expect((await agent.get(`/api/challans?orderId=${s.order}&invoiced=false`)).body.data.map((c: { id: string }) => c.id)).toEqual([s.challans[1]]);

    let order = (await agent.get(`/api/customer-orders/${s.order}`)).body.data;
    expect(order.state).toBe('DELIVERED');
    expect(order.lines.map((l: { invoicedQty: string }) => l.invoicedQty)).toEqual(['100.000', '12.000', '1.000']);

    const rest = await invoice(agent, 'inv-key-0002', {
      orderId: s.order,
      date: '2026-12-20',
      challanIds: [s.challans[1]],
      serviceLines: [
        { orderLineId: s.lines.service, description: 'Wiring work, phase 2', unitLabel: 'job', qty: '1', rate: '15000' },
        { description: 'Extra trunking', unitLabel: 'job', qty: '1', rate: '2000' },
      ],
      vatRate: '0',
    });
    expect(rest.status).toBe(201);
    expect(rest.body.data).toMatchObject({ invoiceNo: 'INV-2026-000002', total: '18947.50', vatAmount: '0.00' }); // 20.5 × 95 + 15,000 + 2,000
    order = (await agent.get(`/api/customer-orders/${s.order}`)).body.data;
    expect(order.state).toBe('INVOICED');

    const list = await agent.get(`/api/eng-invoices?customerId=${s.customer}&paymentStatus=DUE`);
    expect(list.body.data.map((i: { invoiceNo: string }) => i.invoiceNo)).toEqual(['INV-2026-000002', 'INV-2026-000001']);
    expect((await agent.get('/api/eng-invoices?q=inv-2026-000001')).body.meta.total).toBe(1);
    expect(await AuditLog.countDocuments({ entity: 'EngInvoice', action: 'CREATE' })).toBe(2);

    const statement = await agent.get(`/api/customers/${s.customer}/ledger`);
    expect(statement.status).toBe(200);
    expect(JSON.stringify(statement.body.data)).toContain('INV-2026-000001');

    const pdf = await agent.get(`/api/eng-invoices/${String(first.body.data.id)}/pdf`).buffer(true).responseType('blob');
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const body: unknown = pdf.body;
    if (!Buffer.isBuffer(body)) throw new Error('no file');
    expect(body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('refuses a challan twice, another order’s line, more service than is left, a bad VAT rate and a discount above the subtotal', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const base = { orderId: s.order, date: '2026-12-15', vatRate: '15' };
    const pathOf = (r: { body: { error: { details?: { path: string }[] } } }) => r.body.error.details?.[0]?.path;

    expect((await invoice(agent, 'inv-key-0010', { ...base, challanIds: [s.challans[0]] })).status).toBe(201);
    expect(pathOf(await invoice(agent, 'inv-key-0011', { ...base, challanIds: [s.challans[0]] }))).toBe('challanIds.0');
    expect(pathOf(await invoice(agent, 'inv-key-0012', { ...base, serviceLines: [{ orderLineId: s.lines.cable, description: 'x', unitLabel: 'job', qty: '1', rate: '1' }] }))).toBe(
      'serviceLines.0.orderLineId',
    );
    const over = await invoice(agent, 'inv-key-0013', { ...base, serviceLines: [{ orderLineId: s.lines.service, description: 'Wiring', unitLabel: 'job', qty: '3', rate: '15000' }] });
    expect(over.body.error.details).toEqual([expect.objectContaining({ path: 'serviceLines.0.qty', message: 'Only 2.000 job left to invoice' })]);
    expect(pathOf(await invoice(agent, 'inv-key-0014', { ...base, vatRate: '12', challanIds: [s.challans[1]] }))).toBe('vatRate');
    expect(pathOf(await invoice(agent, 'inv-key-0015', { ...base, discount: '99999', challanIds: [s.challans[1]] }))).toBe('discount');
    expect(pathOf(await invoice(agent, 'inv-key-0016', { ...base }))).toBe('challanIds');
    expect(pathOf(await invoice(agent, 'inv-key-0017', { ...base, dueDate: '2026-12-01', challanIds: [s.challans[1]] }))).toBe('dueDate');

    // A voided challan can't be invoiced.
    await agent.post(`/api/challans/${s.challans[1] ?? ''}/void`).set(CSRF).send({ reason: 'Wrong load' });
    expect((await invoice(agent, 'inv-key-0018', { ...base, challanIds: [s.challans[1]] })).body.error.details[0].message).toBe('CH-2026-000002 is voided');
    expect(await EngInvoice.countDocuments()).toBe(1);
  });

  it('a void takes it off the ledger, frees its challans and the order’s invoiced quantities', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const made = await invoice(agent, 'inv-key-0020', {
      orderId: s.order,
      date: '2026-12-15',
      challanIds: s.challans,
      serviceLines: [{ orderLineId: s.lines.service, description: 'Wiring work', unitLabel: 'job', qty: '2', rate: '15000' }],
      vatRate: '15',
    });
    const id = String(made.body.data.id);
    expect((await agent.get(`/api/customer-orders/${s.order}`)).body.data.state).toBe('INVOICED');

    // While invoiced, the challan can't be voided.
    expect((await agent.post(`/api/challans/${s.challans[0] ?? ''}/void`).set(CSRF).send({ reason: 'Try' })).status).toBe(422);

    const voided = await agent.post(`/api/eng-invoices/${id}/void`).set(CSRF).send({ reason: 'Wrong VAT rate' });
    expect(voided.status).toBe(200);
    expect(voided.body.data).toMatchObject({ status: 'VOIDED', due: '0.00', void: { reason: 'Wrong VAT rate' } });
    expect(await balanceOf(s.customer)).toBe(0);
    expect(await LedgerEntry.countDocuments({ kind: 'VOID_REVERSAL', 'ref.id': made.body.data.id })).toBe(1);
    expect(await Challan.countDocuments({ invoice: { $ne: null } })).toBe(0);
    const order = (await agent.get(`/api/customer-orders/${s.order}`)).body.data;
    expect(order).toMatchObject({ state: 'DELIVERED' });
    expect(order.lines.map((l: { invoicedQty: string }) => l.invoicedQty)).toEqual(['0.000', '0.000', '0.000']);
    expect((await agent.post(`/api/eng-invoices/${id}/void`).set(CSRF).send({ reason: 'Again' })).status).toBe(422);

    // Payments (built later) set paidAmount; an invoice with money on it can't be voided.
    const again = await invoice(agent, 'inv-key-0021', { orderId: s.order, date: '2026-12-16', challanIds: [s.challans[0]], vatRate: '0' });
    await EngInvoice.updateOne({ _id: again.body.data.id }, { $set: { paidAmount: 100 } });
    const blocked = await agent.post(`/api/eng-invoices/${String(again.body.data.id)}/void`).set(CSRF).send({ reason: 'Wrong' });
    expect(blocked.status).toBe(422);
  });

  it('two invoices racing for one challan: one is saved, the other refused', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const body = { orderId: s.order, date: '2026-12-15', challanIds: [s.challans[0]], vatRate: '15' };
    const results = await Promise.all([invoice(agent, 'inv-key-0030', body), invoice(agent, 'inv-key-0031', body)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await EngInvoice.countDocuments()).toBe(1);
    expect(await LedgerEntry.countDocuments({ kind: 'ENG_INVOICE' })).toBe(1);
  });

  it('is Admin only', async () => {
    const { agent: manager } = await loginAs('MANAGER');
    expect((await manager.get('/api/eng-invoices')).status).toBe(403);
    expect((await manager.post('/api/eng-invoices').set(CSRF).set('Idempotency-Key', 'inv-key-0040').send({})).status).toBe(403);
  });
});
