import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { Bill } from '../src/modules/bills/bill.model';
import { LedgerEntry } from '../src/modules/ledger/ledger-entry.model';
import { Product } from '../src/modules/products/product.model';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { VendorOrder } from '../src/modules/vendor-orders/vendor-order.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

interface Setup {
  supplier: string;
  other: string;
  cement: string;
  rod: string;
  job: string;
}

async function setup(agent: TestAgent): Promise<Setup> {
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Civil' });
  const bag = await agent.post('/api/units').set(CSRF).send({ name: 'Bag', shortName: 'bag', allowDecimals: false });
  const base = { categoryId: category.body.data.id, unitId: bag.body.data.id, minStock: '0' };
  const cement = String((await agent.post('/api/products').set(CSRF).send({ ...base, code: 'CEM-1', name: 'Cement' })).body.data.id);
  const rod = String((await agent.post('/api/products').set(CSRF).send({ ...base, code: 'ROD-1', name: 'Rod bundle' })).body.data.id);
  const supplier = String((await agent.post('/api/suppliers').set(CSRF).send({ name: 'Shah Cement Depot', phone: '01711000000' })).body.data.id);
  const other = String((await agent.post('/api/suppliers').set(CSRF).send({ name: 'Crane Hire Co', isSubcontractor: true })).body.data.id);
  const customer = String((await agent.post('/api/customers').set(CSRF).send({ name: 'Akij Steel Ltd', type: 'CORPORATE' })).body.data.id);
  const job = await agent
    .post('/api/customer-orders')
    .set(CSRF)
    .set('Idempotency-Key', 'job-key-pur')
    .send({ kind: 'DIRECT', customerId: customer, title: 'Shed 4 floor', lines: [{ lineType: 'SERVICE', description: 'Floor work', unitLabel: 'job', qty: '1', rate: '90000' }] });
  return { supplier, other, cement, rod, job: String(job.body.data.id) };
}

/** 100 bags of cement at ৳500, 10 cft sand at ৳60 (site material, not stock), crane hire 1 job at ৳8,000; VAT ৳1,000. */
const poBody = (s: Setup) => ({
  supplierId: s.supplier,
  orderId: s.job,
  date: '2026-12-05',
  expectedDate: '2026-12-12',
  lines: [
    { lineType: 'GOODS', productId: s.cement, qty: '100', rate: '500' },
    { lineType: 'GOODS', description: 'Sand', unitLabel: 'cft', qty: '10', rate: '60' },
    { lineType: 'SERVICE', description: 'Crane hire', unitLabel: 'job', qty: '1', rate: '8000' },
  ],
  vatAmount: '1000',
  terms: 'Delivery at site. Payment in 30 days.',
});
const newPo = (agent: TestAgent, key: string, body: object) => agent.post('/api/vendor-orders').set(CSRF).set('Idempotency-Key', key).send(body);
const newBill = (agent: TestAgent, key: string, body: object) => agent.post('/api/bills').set(CSRF).set('Idempotency-Key', key).send(body);
const receive = (agent: TestAgent, key: string, body: object) => agent.post('/api/stock-receipts').set(CSRF).set('Idempotency-Key', key).send(body);
const balanceOf = async (id: string) => (await Supplier.findById(id).lean())?.balance;
type PoLine = { id: string; billedQty: string; receivedQty: string };

describe('FR-B2-01 PO issued: draft, issue, cancel', () => {
  it('saves a draft, edits it, issues it (locked), prints it; numbers run PO-YYYY', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const created = await newPo(agent, 'po-key-0001', poBody(s));
    expect(created.status).toBe(201);
    // 100 × 500 + 10 × 60 + 8,000 = 58,600; + 1,000 VAT = 59,600
    expect(created.body.data).toMatchObject({
      poNo: 'PO-2026-000001',
      state: 'DRAFT',
      supplier: { name: 'Shah Cement Depot' },
      order: { title: 'Shed 4 floor' },
      subtotal: '58600.00',
      vatAmount: '1000.00',
      total: '59600.00',
      issuedAt: null,
    });
    expect(created.body.data.lines[0]).toMatchObject({ description: 'Cement', unitLabel: 'bag', product: { code: 'CEM-1' }, billedQty: '0.000', receivedQty: '0.000' });
    const id = String(created.body.data.id);

    const edited = await agent.patch(`/api/vendor-orders/${id}`).set(CSRF).send({ vatAmount: '0', terms: 'Delivery at site.' });
    expect(edited.status).toBe(200);
    expect(edited.body.data).toMatchObject({ total: '58600.00', terms: 'Delivery at site.' });

    const issued = await agent.post(`/api/vendor-orders/${id}/issue`).set(CSRF).send({});
    expect(issued.status).toBe(200);
    expect(issued.body.data.state).toBe('ISSUED');
    expect(issued.body.data.issuedAt).not.toBeNull();
    expect((await agent.post(`/api/vendor-orders/${id}/issue`).set(CSRF).send({})).status).toBe(422);
    expect((await agent.patch(`/api/vendor-orders/${id}`).set(CSRF).send({ terms: 'x' })).status).toBe(422);

    const pdf = await agent.get(`/api/vendor-orders/${id}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');

    const list = await agent.get(`/api/vendor-orders?supplierId=${s.supplier}&state=ISSUED&q=po-2026`);
    expect(list.body.data.map((r: { poNo: string }) => r.poNo)).toEqual(['PO-2026-000001']);
    expect((await agent.get(`/api/vendor-orders?orderId=${s.job}`)).body.meta.total).toBe(1);
  });

  it('rejects bad lines and dates; cancels a draft; a cancelled PO takes no bills', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const bad = await newPo(agent, 'po-key-0010', { ...poBody(s), expectedDate: '2026-12-01', lines: [{ lineType: 'SERVICE', productId: s.cement, qty: '1', rate: '1' }, { lineType: 'GOODS', qty: '1', rate: '1' }] });
    expect(bad.status).toBe(400);
    const paths = (bad.body.error.details as { path: string }[]).map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['expectedDate', 'lines.0.productId', 'lines.1.description', 'lines.1.unitLabel']));
    const halfBag = await newPo(agent, 'po-key-0011', { ...poBody(s), lines: [{ lineType: 'GOODS', productId: s.cement, qty: '1.5', rate: '500' }] });
    expect(halfBag.status).toBe(400);
    expect(halfBag.body.error.details[0].path).toBe('lines.0.qty');

    const draft = await newPo(agent, 'po-key-0012', poBody(s));
    const id = String(draft.body.data.id);
    const billFromDraft = await newBill(agent, 'bill-key-0010', { supplierId: s.supplier, vendorOrderId: id, date: '2026-12-10', lines: [{ description: 'x', qty: '1', rate: '1' }] });
    expect(billFromDraft.status).toBe(400);
    expect(billFromDraft.body.error.details[0]).toMatchObject({ path: 'vendorOrderId', message: expect.stringContaining('draft') });

    const cancelled = await agent.post(`/api/vendor-orders/${id}/cancel`).set(CSRF).send({ reason: 'Wrong supplier' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data).toMatchObject({ state: 'CANCELLED', cancel: { reason: 'Wrong supplier' } });
    expect((await agent.post(`/api/vendor-orders/${id}/cancel`).set(CSRF).send({ reason: 'Again' })).status).toBe(422);
    expect((await agent.post(`/api/vendor-orders/${id}/issue`).set(CSRF).send({})).status).toBe(422);
    const billFromCancelled = await newBill(agent, 'bill-key-0011', { supplierId: s.supplier, vendorOrderId: id, date: '2026-12-10', lines: [{ description: 'x', qty: '1', rate: '1' }] });
    expect(billFromCancelled.body.error.details[0].message).toContain('cancelled');
  });
});

describe('FR-B2-02 FR-B2-03 supplier bills from a PO issued, and stock receipts against it', () => {
  it('bills a PO in two parts (Partly billed, then Billed), credits the supplier, and voids a bill back', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const po = await newPo(agent, 'po-key-0020', poBody(s));
    const poId = String(po.body.data.id);
    const [cement, sand, crane] = po.body.data.lines as PoLine[];
    if (!cement || !sand || !crane) throw new Error('no lines');
    await agent.post(`/api/vendor-orders/${poId}/issue`).set(CSRF).send({});

    const first = await newBill(agent, 'bill-key-0020', {
      supplierId: s.supplier,
      vendorOrderId: poId,
      supplierBillNo: 'SCD/778',
      date: '2026-12-10',
      dueDate: '2027-01-09',
      lines: [
        { vendorOrderLineId: cement.id, description: 'Cement', qty: '40', rate: '500' },
        { vendorOrderLineId: crane.id, description: 'Crane hire', qty: '1', rate: '8000' },
      ],
      vatAmount: '400',
    });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      billNo: 'BILL-2026-000001',
      supplierBillNo: 'SCD/778',
      vendorOrder: { poNo: 'PO-2026-000001' },
      order: { title: 'Shed 4 floor' },
      subtotal: '28000.00',
      total: '28400.00',
      paidAmount: '0.00',
      due: '28400.00',
      paymentStatus: 'DUE',
      status: 'ACTIVE',
    });
    expect(await balanceOf(s.supplier)).toBe(2_840_000);
    let view = (await agent.get(`/api/vendor-orders/${poId}`)).body.data;
    expect(view.state).toBe('PARTLY_BILLED');
    expect(view.lines.map((l: PoLine) => l.billedQty)).toEqual(['40.000', '0.000', '1.000']);

    const over = await newBill(agent, 'bill-key-0021', { supplierId: s.supplier, vendorOrderId: poId, date: '2026-12-11', lines: [{ vendorOrderLineId: cement.id, description: 'Cement', qty: '61', rate: '500' }] });
    expect(over.status).toBe(400);
    expect(over.body.error.details[0]).toMatchObject({ path: 'lines.0.qty', message: expect.stringContaining('left to bill') });
    const wrongSupplier = await newBill(agent, 'bill-key-0022', { supplierId: s.other, vendorOrderId: poId, date: '2026-12-11', lines: [{ description: 'x', qty: '1', rate: '1' }] });
    expect(wrongSupplier.body.error.details[0].path).toBe('supplierId');
    const noPo = await newBill(agent, 'bill-key-0023', { supplierId: s.supplier, date: '2026-12-11', lines: [{ vendorOrderLineId: cement.id, description: 'x', qty: '1', rate: '1' }] });
    expect(noPo.body.error.details[0].path).toBe('lines.0.vendorOrderLineId');

    // The rest, plus transport that was not on the PO.
    const second = await newBill(agent, 'bill-key-0024', {
      supplierId: s.supplier,
      vendorOrderId: poId,
      date: '2026-12-12',
      lines: [
        { vendorOrderLineId: cement.id, description: 'Cement', qty: '60', rate: '500' },
        { vendorOrderLineId: sand.id, description: 'Sand', qty: '10', rate: '60' },
        { description: 'Transport', qty: '1', rate: '1500' },
      ],
    });
    expect(second.status).toBe(201);
    expect(second.body.data.total).toBe('32100.00');
    expect(await balanceOf(s.supplier)).toBe(6_050_000);
    expect((await agent.get(`/api/vendor-orders/${poId}`)).body.data.state).toBe('BILLED');

    const statement = await agent.get(`/api/suppliers/${s.supplier}/ledger`);
    expect(statement.status).toBe(200);
    expect(await LedgerEntry.countDocuments({ partyType: 'SUPPLIER', kind: 'BILL' })).toBe(2);
    expect((await agent.get(`/api/bills?vendorOrderId=${poId}&paymentStatus=DUE`)).body.meta.total).toBe(2);
    expect((await agent.get('/api/bills?q=scd/7')).body.data.map((b: { billNo: string }) => b.billNo)).toEqual(['BILL-2026-000001']);
    expect((await agent.get(`/api/bills/${String(first.body.data.id)}/pdf`)).headers['content-type']).toBe('application/pdf');

    // Cancelling is refused once something is billed.
    expect((await agent.post(`/api/vendor-orders/${poId}/cancel`).set(CSRF).send({ reason: 'No longer needed' })).status).toBe(422);

    const voided = await agent.post(`/api/bills/${String(second.body.data.id)}/void`).set(CSRF).send({ reason: 'Bill sent twice' });
    expect(voided.status).toBe(200);
    expect(voided.body.data).toMatchObject({ status: 'VOIDED', due: '0.00', void: { reason: 'Bill sent twice' } });
    expect(await balanceOf(s.supplier)).toBe(2_840_000);
    view = (await agent.get(`/api/vendor-orders/${poId}`)).body.data;
    expect(view.state).toBe('PARTLY_BILLED');
    expect(view.lines.map((l: PoLine) => l.billedQty)).toEqual(['40.000', '0.000', '1.000']);
    expect((await agent.post(`/api/bills/${String(second.body.data.id)}/void`).set(CSRF).send({ reason: 'Again' })).status).toBe(422);

    // Money allocated blocks the void (payments will set paidAmount).
    await Bill.updateOne({ _id: first.body.data.id }, { $set: { paidAmount: 100 } });
    expect((await agent.post(`/api/bills/${String(first.body.data.id)}/void`).set(CSRF).send({ reason: 'Test' })).status).toBe(422);
  });

  it('a standalone bill needs no PO; a VAT-only zero bill posts nothing', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const bill = await newBill(agent, 'bill-key-0030', { supplierId: s.other, orderId: s.job, date: '2026-12-08', lines: [{ description: 'Crane, half day', qty: '0.5', rate: '8000' }] });
    expect(bill.status).toBe(201);
    expect(bill.body.data).toMatchObject({ vendorOrder: null, order: { title: 'Shed 4 floor' }, total: '4000.00' });
    expect(await balanceOf(s.other)).toBe(400_000);
    const zero = await newBill(agent, 'bill-key-0031', { supplierId: s.other, date: '2026-12-08', lines: [{ description: 'Free sample', qty: '1', rate: '0' }] });
    expect(zero.status).toBe(201);
    expect(await LedgerEntry.countDocuments({ 'ref.id': zero.body.data.id })).toBe(0);
    expect((await newBill(agent, 'bill-key-0032', { supplierId: s.other, date: '2026-12-08', dueDate: '2026-12-01', lines: [{ description: 'x', qty: '1', rate: '1' }] })).status).toBe(400);
  });

  it('receives PO goods into stock up to what is left; a void takes them off the PO again', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const po = await newPo(agent, 'po-key-0040', poBody(s));
    const poId = String(po.body.data.id);
    await agent.post(`/api/vendor-orders/${poId}/issue`).set(CSRF).send({});

    const rcv = await receive(agent, 'rcv-key-0040', { date: '2026-12-09', vendorOrderId: poId, lines: [{ productId: s.cement, qty: '60', unitCost: '500' }] });
    expect(rcv.status).toBe(201);
    expect(rcv.body.data).toMatchObject({ supplier: { name: 'Shah Cement Depot' }, vendorOrder: { poNo: 'PO-2026-000001' } });
    expect((await Product.findById(s.cement).lean())?.stockQty).toBe(60_000);
    expect((await agent.get(`/api/vendor-orders/${poId}`)).body.data.lines[0].receivedQty).toBe('60.000');
    expect((await agent.get(`/api/stock-receipts?vendorOrderId=${poId}`)).body.meta.total).toBe(1);

    const over = await receive(agent, 'rcv-key-0041', { date: '2026-12-09', vendorOrderId: poId, lines: [{ productId: s.cement, qty: '41', unitCost: '500' }] });
    expect(over.body.error.details[0]).toMatchObject({ path: 'lines.0.qty', message: expect.stringContaining('left to receive') });
    const notOnPo = await receive(agent, 'rcv-key-0042', { date: '2026-12-09', vendorOrderId: poId, lines: [{ productId: s.rod, qty: '1', unitCost: '500' }] });
    expect(notOnPo.body.error.details[0].path).toBe('lines.0.productId');
    const otherSupplier = await receive(agent, 'rcv-key-0043', { date: '2026-12-09', vendorOrderId: poId, supplierId: s.other, lines: [{ productId: s.cement, qty: '1', unitCost: '500' }] });
    expect(otherSupplier.body.error.details[0].path).toBe('supplierId');

    // Cancelling is refused once goods are received.
    expect((await agent.post(`/api/vendor-orders/${poId}/cancel`).set(CSRF).send({ reason: 'No longer needed' })).status).toBe(422);
    const voided = await agent.post(`/api/stock-receipts/${String(rcv.body.data.id)}/void`).set(CSRF).send({ reason: 'Wrong PO' });
    expect(voided.status).toBe(200);
    expect((await agent.get(`/api/vendor-orders/${poId}`)).body.data.lines[0].receivedQty).toBe('0.000');
    expect((await agent.post(`/api/vendor-orders/${poId}/cancel`).set(CSRF).send({ reason: 'No longer needed' })).status).toBe(200);
  });

  it('two bills racing for the last of a PO line: one is saved', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const po = await newPo(agent, 'po-key-0050', poBody(s));
    const poId = String(po.body.data.id);
    const cement = (po.body.data.lines as PoLine[])[0];
    await agent.post(`/api/vendor-orders/${poId}/issue`).set(CSRF).send({});
    const body = { supplierId: s.supplier, vendorOrderId: poId, date: '2026-12-10', lines: [{ vendorOrderLineId: cement?.id, description: 'Cement', qty: '100', rate: '500' }] };
    const results = await Promise.all([newBill(agent, 'bill-key-0050', body), newBill(agent, 'bill-key-0051', body)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await VendorOrder.findById(poId).lean())?.lines[0]?.billedQty).toBe(100_000);
    expect(await balanceOf(s.supplier)).toBe(5_000_000);
  });

  it("keeps the supplier's bill file; only Admin reads it", async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const bill = await newBill(agent, 'bill-key-0060', { supplierId: s.supplier, date: '2026-12-08', lines: [{ description: 'Cement', qty: '1', rate: '500' }] });
    const bytes = Buffer.from('%PDF-1.4 supplier bill');
    const up = await agent.post(`/api/bills/${String(bill.body.data.id)}/attachments`).set(CSRF).attach('file', bytes, 'SCD 778.pdf');
    expect(up.status).toBe(201);
    expect(up.body.data.attachments).toEqual([expect.objectContaining({ originalName: 'SCD 778.pdf', size: bytes.length })]);
    expect((await agent.get(`/api/files/${String(up.body.data.attachments[0].id)}`)).status).toBe(200);
  });
});

describe('Purchasing is Admin only', () => {
  it('Manager gets 403 on POs issued and bills', async () => {
    const { agent } = await loginAs('MANAGER');
    expect((await agent.get('/api/vendor-orders')).status).toBe(403);
    expect((await agent.get('/api/bills')).status).toBe(403);
  });
});
