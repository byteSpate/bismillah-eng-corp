import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { Bill } from '../src/modules/bills/bill.model';
import { CustomerOrder } from '../src/modules/customer-orders/customer-order.model';
import { Customer } from '../src/modules/customers/customer.model';
import { EngInvoice } from '../src/modules/eng-invoices/eng-invoice.model';
import { LedgerEntry } from '../src/modules/ledger/ledger-entry.model';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { CSRF, loginAs, useTestDb } from './helpers';

useTestDb();

interface Setup {
  customer: string;
  supplier: string;
  order: string;
  invoices: [string, string];
  bill: string;
}

/**
 * A job (wiring work 2 jobs at ৳15,000) billed in two invoices of ৳15,000 each, and a supplier bill
 * of ৳8,000. The customer has an opening due of ৳2,000, the supplier an opening payable of ৳3,000.
 */
async function setup(agent: TestAgent): Promise<Setup> {
  const customer = String((await agent.post('/api/customers').set(CSRF).send({ name: 'Akij Steel Ltd', type: 'CORPORATE', openingDue: '2000' })).body.data.id);
  const supplier = String((await agent.post('/api/suppliers').set(CSRF).send({ name: 'Crane Hire Co', isSubcontractor: true, openingPayable: '3000' })).body.data.id);
  const order = await agent
    .post('/api/customer-orders')
    .set(CSRF)
    .set('Idempotency-Key', 'job-key-pay')
    .send({ kind: 'DIRECT', customerId: customer, title: 'Shed 5 wiring', lines: [{ lineType: 'SERVICE', description: 'Wiring work', unitLabel: 'job', qty: '2', rate: '15000' }] });
  const orderId = String(order.body.data.id);
  const line = String(order.body.data.lines[0].id);
  const inv = (key: string, date: string) =>
    agent
      .post('/api/eng-invoices')
      .set(CSRF)
      .set('Idempotency-Key', key)
      .send({ orderId, date, challanIds: [], serviceLines: [{ orderLineId: line, description: 'Wiring work', unitLabel: 'job', qty: '1', rate: '15000' }], discount: '0', vatRate: '0' });
  const i1 = await inv('inv-key-pay1', '2026-12-10');
  const i2 = await inv('inv-key-pay2', '2026-12-12');
  const bill = await agent
    .post('/api/bills')
    .set(CSRF)
    .set('Idempotency-Key', 'bill-key-pay')
    .send({ supplierId: supplier, date: '2026-12-10', lines: [{ description: 'Crane hire', qty: '1', rate: '8000' }], vatAmount: '0' });
  return { customer, supplier, order: orderId, invoices: [String(i1.body.data.id), String(i2.body.data.id)], bill: String(bill.body.data.id) };
}
const pay = (agent: TestAgent, key: string, body: object) => agent.post('/api/payments').set(CSRF).set('Idempotency-Key', key).send(body);
const voidIt = (agent: TestAgent, id: string) => agent.post(`/api/payments/${id}/void`).set(CSRF).send({ reason: 'Entered twice' });
const customerBalance = async (id: string) => (await Customer.findById(id).lean())?.balance;
const supplierBalance = async (id: string) => (await Supplier.findById(id).lean())?.balance;
const orderState = async (id: string) => (await CustomerOrder.findById(id).lean())?.state;
/** Locks the opening balance (it needs one stock line); that posts the opening due and payable. */
async function lock(agent: TestAgent) {
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const unit = await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const product = await agent.post('/api/products').set(CSRF).send({ code: 'SW-1', name: 'Switch', categoryId: category.body.data.id, unitId: unit.body.data.id, minStock: '0' });
  await agent.put('/api/opening').set(CSRF).send({ asOfDate: '2026-12-01' });
  await agent.put('/api/opening/stock-lines').set(CSRF).send({ lines: [{ productId: product.body.data.id, qty: '1', unitCost: '100' }] });
  return agent.post('/api/opening/lock').set(CSRF);
}

describe('FR-B1-06 payments in against engineering invoices', () => {
  it('takes part and full payment, posts PAYMENT_IN, keeps the rest as credit, and the order turns Paid', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    expect(await orderState(s.order)).toBe('INVOICED');
    // The opening due posts only when the opening balance is locked
    expect(await customerBalance(s.customer)).toBe(3_000_000);

    const dues = await agent.get(`/api/payments/customer-dues?customerId=${s.customer}`);
    expect(dues.status).toBe(200);
    // The opening balance is not locked yet, so the opening due isn't offered.
    expect(dues.body.data).toMatchObject({ balance: '30000.00', credit: '0.00', opening: null });
    expect(dues.body.data.invoices).toEqual([
      expect.objectContaining({ id: s.invoices[0], invoiceNo: 'INV-2026-000001', order: expect.objectContaining({ title: 'Shed 5 wiring' }), due: '15000.00' }),
      expect.objectContaining({ id: s.invoices[1], due: '15000.00' }),
    ]);

    // ৳20,000 by bank: all of invoice 1, ৳5,000 of invoice 2
    const first = await pay(agent, 'pay-key-0001', {
      direction: 'IN',
      customerId: s.customer,
      date: '2026-12-15',
      method: 'BANK',
      amount: '20000',
      reference: 'DBBL-7781',
      allocations: [
        { docType: 'ENG_INVOICE', docId: s.invoices[0], amount: '15000' },
        { docType: 'ENG_INVOICE', docId: s.invoices[1], amount: '5000' },
      ],
    });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      paymentNo: 'EMR-2026-000001',
      direction: 'IN',
      party: { name: 'Akij Steel Ltd' },
      method: 'BANK',
      amount: '20000.00',
      allocated: '20000.00',
      unallocated: '0.00',
      reference: 'DBBL-7781',
      status: 'ACTIVE',
    });
    expect(first.body.data.allocations).toEqual([
      expect.objectContaining({ docType: 'ENG_INVOICE', no: 'INV-2026-000001', amount: '15000.00' }),
      expect.objectContaining({ docType: 'ENG_INVOICE', no: 'INV-2026-000002', amount: '5000.00' }),
    ]);
    expect((await EngInvoice.findById(s.invoices[0]).lean())?.paymentStatus).toBe('PAID');
    expect((await EngInvoice.findById(s.invoices[1]).lean())).toMatchObject({ paidAmount: 500_000, paymentStatus: 'PARTIAL' });
    expect(await customerBalance(s.customer)).toBe(1_000_000);
    expect(await LedgerEntry.countDocuments({ kind: 'PAYMENT_IN', credit: 2_000_000, 'ref.no': 'EMR-2026-000001' })).toBe(1);
    expect(await orderState(s.order)).toBe('INVOICED');

    // ৳12,000 cash: the last ৳10,000 of invoice 2, ৳2,000 left as credit
    const second = await pay(agent, 'pay-key-0002', {
      direction: 'IN',
      customerId: s.customer,
      date: '2026-12-16',
      method: 'CASH',
      amount: '12000',
      allocations: [{ docType: 'ENG_INVOICE', docId: s.invoices[1], amount: '10000' }],
    });
    expect(second.body.data).toMatchObject({ paymentNo: 'EMR-2026-000002', unallocated: '2000.00' });
    expect(await orderState(s.order)).toBe('PAID');
    expect((await agent.get(`/api/payments/customer-dues?customerId=${s.customer}`)).body.data).toMatchObject({ credit: '2000.00', invoices: [] });

    // Voiding the first receipt makes both invoices due again and the order leaves Paid
    const voided = await voidIt(agent, String(first.body.data.id));
    expect(voided.status).toBe(200);
    expect(voided.body.data).toMatchObject({ status: 'VOIDED', void: { reason: 'Entered twice' } });
    expect((await EngInvoice.findById(s.invoices[0]).lean())).toMatchObject({ paidAmount: 0, paymentStatus: 'DUE' });
    expect((await EngInvoice.findById(s.invoices[1]).lean())).toMatchObject({ paidAmount: 1_000_000, paymentStatus: 'PARTIAL' });
    expect(await orderState(s.order)).toBe('INVOICED');
    // 30,000 − 12,000 still received
    expect(await customerBalance(s.customer)).toBe(1_800_000);
    expect((await voidIt(agent, String(first.body.data.id))).status).toBe(422);

    // Lists, view, PDF
    const list = await agent.get('/api/payments?direction=IN');
    expect(list.body.data.map((p: { paymentNo: string }) => p.paymentNo)).toEqual(['EMR-2026-000002', 'EMR-2026-000001']);
    expect((await agent.get('/api/payments?direction=IN&q=dbbl')).body.data).toHaveLength(1);
    expect((await agent.get('/api/payments?direction=OUT')).body.data).toEqual([]);
    const pdf = await agent.get(`/api/payments/${String(second.body.data.id)}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
  });

  it('refuses more than is owed, someone else’s invoice, a date before the invoice and a voided invoice', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const other = String((await agent.post('/api/customers').set(CSRF).send({ name: 'Walton Ltd', type: 'CORPORATE' })).body.data.id);
    const body = (over: object) => ({ direction: 'IN', customerId: s.customer, date: '2026-12-15', method: 'CASH', amount: '15000', allocations: [{ docType: 'ENG_INVOICE', docId: s.invoices[0], amount: '15000' }], ...over });

    const tooMuch = await pay(agent, 'pay-key-0010', body({ amount: '16000', allocations: [{ docType: 'ENG_INVOICE', docId: s.invoices[0], amount: '16000' }] }));
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error.code).toBe('OVER_PAYMENT');
    expect((await pay(agent, 'pay-key-0011', body({ amount: '100' }))).status).toBe(400);
    expect((await pay(agent, 'pay-key-0012', body({ customerId: other }))).body.error.details[0].path).toBe('allocations.0.docId');
    expect((await pay(agent, 'pay-key-0013', body({ date: '2026-12-01' }))).body.error.details[0].path).toBe('date');
    // Credit must be fully allocated, and there is none yet
    const noCredit = await pay(agent, 'pay-key-0014', body({ method: 'CREDIT_BALANCE' }));
    expect(noCredit.body.error.code).toBe('OVER_PAYMENT');
    // An invoice with payments can't be voided; one without can, and then it can't be paid
    const paid = await pay(agent, 'pay-key-0015', body({}));
    expect(paid.status).toBe(201);
    expect((await agent.post(`/api/eng-invoices/${s.invoices[0]}/void`).set(CSRF).send({ reason: 'Wrong rate' })).status).toBe(422);
    expect((await agent.post(`/api/eng-invoices/${s.invoices[1]}/void`).set(CSRF).send({ reason: 'Wrong rate' })).status).toBe(200);
    expect((await pay(agent, 'pay-key-0016', body({ allocations: [{ docType: 'ENG_INVOICE', docId: s.invoices[1], amount: '1' }], amount: '1' }))).status).toBe(400);
    // Nothing above wrote a ledger entry except the one good receipt
    expect(await LedgerEntry.countDocuments({ kind: 'PAYMENT_IN' })).toBe(1);
  });

  it('takes payment of the opening due only after the lock, up to what is left', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    const opening = { direction: 'IN', customerId: s.customer, date: '2026-12-15', method: 'CASH', amount: '1500', allocations: [{ docType: 'OPENING', docId: s.customer, amount: '1500' }] };
    expect((await pay(agent, 'pay-key-0020', opening)).status).toBe(400);
    expect((await lock(agent)).status).toBe(200);
    expect((await agent.get(`/api/payments/customer-dues?customerId=${s.customer}`)).body.data.opening).toEqual({ due: '2000.00', paid: '0.00', left: '2000.00' });
    const paid = await pay(agent, 'pay-key-0021', opening);
    expect(paid.status).toBe(201);
    expect(paid.body.data.allocations[0]).toMatchObject({ docType: 'OPENING', no: 'Opening due', amount: '1500.00' });
    expect((await pay(agent, 'pay-key-0022', { ...opening, amount: '600', allocations: [{ docType: 'OPENING', docId: s.customer, amount: '600' }] })).body.error.code).toBe('OVER_PAYMENT');
  });
});

describe('FR-B2-03 payments out against bills, with supplier advance', () => {
  it('pays a bill and the opening payable, keeps an advance, uses it, and blocks voiding a used advance', async () => {
    const { agent } = await loginAs('ADMIN');
    const s = await setup(agent);
    expect(await supplierBalance(s.supplier)).toBe(800_000);
    expect((await lock(agent)).status).toBe(200);
    expect(await supplierBalance(s.supplier)).toBe(1_100_000);

    const dues = await agent.get(`/api/payments/dues?supplierId=${s.supplier}`);
    expect(dues.body.data).toMatchObject({ balance: '11000.00', advance: '0.00', opening: { payable: '3000.00', paid: '0.00', due: '3000.00' } });
    expect(dues.body.data.bills).toEqual([expect.objectContaining({ id: s.bill, billNo: 'BILL-2026-000001', due: '8000.00' })]);

    // ৳10,000 by bKash: ৳5,000 of the bill, ৳3,000 opening payable, ৳2,000 advance
    const first = await pay(agent, 'pay-key-0030', {
      direction: 'OUT',
      supplierId: s.supplier,
      date: '2026-12-15',
      method: 'BKASH',
      amount: '10000',
      allocations: [
        { docType: 'BILL', docId: s.bill, amount: '5000' },
        { docType: 'OPENING', docId: s.supplier, amount: '3000' },
      ],
    });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({ paymentNo: 'EPV-2026-000001', direction: 'OUT', party: { name: 'Crane Hire Co' }, allocated: '8000.00', unallocated: '2000.00' });
    expect(await supplierBalance(s.supplier)).toBe(100_000);
    expect(await LedgerEntry.countDocuments({ kind: 'PAYMENT_OUT', debit: 1_000_000, 'ref.no': 'EPV-2026-000001' })).toBe(1);
    expect((await Bill.findById(s.bill).lean())).toMatchObject({ paidAmount: 500_000, paymentStatus: 'PARTIAL' });
    // The opening payable can't now go below what was paid against it
    expect((await agent.post('/api/opening/changes').set(CSRF).send({ target: 'SUPPLIER', supplierId: s.supplier, amount: '2000', reason: 'Old ledger rechecked' })).status).toBe(422);

    // Use ৳2,000 of the advance against the bill: no ledger entry, balance unchanged
    const used = await pay(agent, 'pay-key-0031', {
      direction: 'OUT',
      supplierId: s.supplier,
      date: '2026-12-16',
      method: 'CREDIT_BALANCE',
      amount: '2000',
      allocations: [{ docType: 'BILL', docId: s.bill, amount: '2000' }],
    });
    expect(used.status).toBe(201);
    expect(await supplierBalance(s.supplier)).toBe(100_000);
    expect(await LedgerEntry.countDocuments({ 'ref.no': 'EPV-2026-000002' })).toBe(0);
    expect((await agent.get(`/api/payments/dues?supplierId=${s.supplier}`)).body.data).toMatchObject({ advance: '0.00', opening: null, bills: [expect.objectContaining({ due: '1000.00' })] });
    // More advance than there is
    const tooMuch = await pay(agent, 'pay-key-0032', { direction: 'OUT', supplierId: s.supplier, date: '2026-12-16', method: 'CREDIT_BALANCE', amount: '500', allocations: [{ docType: 'BILL', docId: s.bill, amount: '500' }] });
    expect(tooMuch.body.error.code).toBe('OVER_PAYMENT');
    // CREDIT_BALANCE must be fully allocated
    expect((await pay(agent, 'pay-key-0033', { direction: 'OUT', supplierId: s.supplier, date: '2026-12-16', method: 'CREDIT_BALANCE', amount: '500', allocations: [] })).status).toBe(400);

    // The advance the first payment left has been used, so it can't be voided until that is
    const blocked = await voidIt(agent, String(first.body.data.id));
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.message).toMatch(/advance/);
    expect((await voidIt(agent, String(used.body.data.id))).status).toBe(200);
    expect((await voidIt(agent, String(first.body.data.id))).status).toBe(200);
    expect((await Bill.findById(s.bill).lean())).toMatchObject({ paidAmount: 0, paymentStatus: 'DUE' });
    expect(await supplierBalance(s.supplier)).toBe(1_100_000);

    const list = await agent.get(`/api/payments?direction=OUT&supplierId=${s.supplier}&status=VOIDED`);
    expect(list.body.data).toHaveLength(2);
    expect((await agent.get(`/api/payments/${String(used.body.data.id)}/pdf`)).status).toBe(200);
  });
});

describe('FR-B7-02 payments are Admin only', () => {
  it('Managers and employees can’t see or record payments', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const s = await setup(admin);
    for (const role of ['MANAGER', 'EMPLOYEE'] as const) {
      const { agent } = await loginAs(role);
      expect((await agent.get('/api/payments?direction=IN')).status).toBe(403);
      expect((await agent.get(`/api/payments/dues?supplierId=${s.supplier}`)).status).toBe(403);
      expect((await agent.get(`/api/payments/customer-dues?customerId=${s.customer}`)).status).toBe(403);
      const res = await pay(agent, `pay-key-${role}`, { direction: 'IN', customerId: s.customer, date: '2026-12-15', method: 'CASH', amount: '1', allocations: [] });
      expect(res.status).toBe(403);
    }
  });
});
