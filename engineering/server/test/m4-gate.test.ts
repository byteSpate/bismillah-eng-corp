import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { stockIntegrity } from '../src/jobs/stock-integrity';
import { CustomerOrder } from '../src/modules/customer-orders/customer-order.model';
import { Customer } from '../src/modules/customers/customer.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import { Product } from '../src/modules/products/product.model';
import { findDrift } from '../src/modules/stock/stock.service';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { CSRF, loginAs, useTestDb } from './helpers';

/**
 * The M4 gate (plan.md, M4 row): after a mixed run of every Engineering stock and money document on
 * the same products and parties, each stock counter equals the sum of its movements (schema.md §12
 * rule 1) and each cached party balance equals its ledger (rule 10). Along the way: PO → two
 * challans → invoices → part and full payment show the right states, over-delivery is blocked, and
 * voiding a challan restores stock. The race test (two challans for the last unit, SC-2) is in
 * `challans.e2e.test.ts`; the guard on every route is in `route-permissions.test.ts`.
 */
useTestDb();

let keySeq = 0;
const key = () => `m4-gate-${String(++keySeq).padStart(5, '0')}`;

async function post(agent: TestAgent, path: string, body: object, status = 201) {
  const res = await agent.post(path).set(CSRF).set('Idempotency-Key', key()).send(body);
  expect(res.status, `${path} ${JSON.stringify(res.body.error ?? null)}`).toBe(status);
  return res;
}
const idOf = (res: { body: { data: { id: string } } }) => res.body.data.id;
const stockOf = async (id: string) => (await Product.findById(id, { stockQty: 1 }).lean())?.stockQty;
const stateOf = async (id: string) => (await CustomerOrder.findById(id, { state: 1 }).lean())?.state;

describe('M4 gate', () => {
  it('SC-1 FR-B1-07: after opening, PO issued, receipts, a bill, an adjustment, challans, a void, invoices and payments, stock and ledgers still agree', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const category = await admin.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
    const piece = await admin.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
    const base = { categoryId: category.body.data.id, unitId: piece.body.data.id, minStock: '0' };
    const sw = idOf(await admin.post('/api/products').set(CSRF).send({ ...base, code: 'SW-1', name: 'Switch' }));
    const cable = idOf(await admin.post('/api/products').set(CSRF).send({ ...base, code: 'CBL-1', name: 'Cable roll' }));
    const customer = idOf(await admin.post('/api/customers').set(CSRF).send({ name: 'Akij Steel Ltd', type: 'CORPORATE', openingDue: '2000' }));
    const supplier = idOf(await admin.post('/api/suppliers').set(CSRF).send({ name: 'Switch Depot', openingPayable: '3000' }));

    // Opening balance: 10 switches, locked (posts the opening due and payable)
    await admin.put('/api/opening').set(CSRF).send({ asOfDate: '2026-12-01' });
    await admin.put('/api/opening/stock-lines').set(CSRF).send({ lines: [{ productId: sw, qty: '10', unitCost: '100' }] });
    expect((await admin.post('/api/opening/lock').set(CSRF)).status).toBe(200);

    // PO issued for 20 switches → received against it → billed
    const po = await post(admin, '/api/vendor-orders', { supplierId: supplier, date: '2026-12-02', lines: [{ lineType: 'GOODS', productId: sw, qty: '20', rate: '110' }], vatAmount: '0' });
    const poId = idOf(po);
    const poLine = String(po.body.data.lines[0].id);
    expect((await admin.post(`/api/vendor-orders/${poId}/issue`).set(CSRF).send({})).status).toBe(200);
    await post(admin, '/api/stock-receipts', { date: '2026-12-03', vendorOrderId: poId, lines: [{ productId: sw, qty: '20', unitCost: '110' }] });
    const bill = idOf(await post(admin, '/api/bills', { supplierId: supplier, vendorOrderId: poId, date: '2026-12-03', lines: [{ vendorOrderLineId: poLine, description: 'Switch', qty: '20', rate: '110' }], vatAmount: '0' }));

    // Cable: 50 received; 5 more received by mistake and voided; a count finds 48
    await post(admin, '/api/stock-receipts', { date: '2026-12-03', supplierId: supplier, lines: [{ productId: cable, qty: '50', unitCost: '80' }] });
    const extra = idOf(await post(admin, '/api/stock-receipts', { date: '2026-12-03', supplierId: supplier, lines: [{ productId: cable, qty: '5', unitCost: '80' }] }));
    expect((await admin.post(`/api/stock-receipts/${extra}/void`).set(CSRF).send({ reason: 'Entered twice' })).status).toBe(200);
    await post(admin, '/api/stock-adjustments', { date: '2026-12-04', reason: 'Monthly count', lines: [{ productId: cable, countedQty: '48' }] });
    expect(await stockOf(sw)).toBe(30_000);
    expect(await stockOf(cable)).toBe(48_000);

    // PO received: 12 switches, 30 cable rolls and the fitting work
    const order = await post(admin, '/api/customer-orders', {
      kind: 'PO',
      customerPoNo: 'AK-77',
      poDate: '2026-12-05',
      customerId: customer,
      title: 'Shed 9 wiring',
      lines: [
        { lineType: 'GOODS', productId: sw, qty: '12', rate: '250' },
        { lineType: 'GOODS', productId: cable, qty: '30', rate: '95' },
        { lineType: 'SERVICE', description: 'Fitting work', unitLabel: 'job', qty: '1', rate: '15000' },
      ],
    });
    const orderId = idOf(order);
    const [swLine, cableLine, serviceLine] = (order.body.data.lines as { id: string }[]).map((l) => l.id);
    if (!swLine || !cableLine || !serviceLine) throw new Error('order lines missing');
    expect(await stateOf(orderId)).toBe('RECEIVED');

    // Challan 1: half the switches and all the cable
    const ch1 = idOf(await post(admin, '/api/challans', { orderId, date: '2026-12-06', lines: [{ orderLineId: swLine, qty: '6' }, { orderLineId: cableLine, qty: '30' }] }));
    expect(await stateOf(orderId)).toBe('PARTLY_DELIVERED');
    // Challan 2, voided: the switches come back and the order goes back to partly delivered
    const ch2 = idOf(await post(admin, '/api/challans', { orderId, date: '2026-12-07', lines: [{ orderLineId: swLine, qty: '6' }] }));
    expect(await stateOf(orderId)).toBe('DELIVERED');
    expect(await stockOf(sw)).toBe(18_000);
    expect((await admin.post(`/api/challans/${ch2}/void`).set(CSRF).send({ reason: 'Wrong date' })).status).toBe(200);
    expect(await stockOf(sw)).toBe(24_000);
    expect(await stateOf(orderId)).toBe('PARTLY_DELIVERED');
    // Challan 2 again; one more switch than ordered is refused and saves nothing
    const ch3 = idOf(await post(admin, '/api/challans', { orderId, date: '2026-12-08', lines: [{ orderLineId: swLine, qty: '6' }] }));
    const over = await post(admin, '/api/challans', { orderId, date: '2026-12-08', lines: [{ orderLineId: swLine, qty: '1' }] }, 409);
    expect(over.body.error.code).toBe('OVER_DELIVERY');
    expect(await stockOf(sw)).toBe(18_000);
    expect(await stockOf(cable)).toBe(18_000);
    expect(await stateOf(orderId)).toBe('DELIVERED');

    // Two invoices: challan 1 + the service (6 × 250 + 30 × 95 + 15,000 = 19,350), then challan 2 (1,500)
    const noVat = { discount: '0', vatRate: '0' };
    const inv1 = idOf(
      await post(admin, '/api/eng-invoices', {
        orderId,
        date: '2026-12-09',
        challanIds: [ch1],
        serviceLines: [{ orderLineId: serviceLine, description: 'Fitting work', unitLabel: 'job', qty: '1', rate: '15000' }],
        ...noVat,
      }),
    );
    expect(await stateOf(orderId)).toBe('DELIVERED');
    const inv2 = idOf(await post(admin, '/api/eng-invoices', { orderId, date: '2026-12-10', challanIds: [ch3], serviceLines: [], ...noVat }));
    expect(await stateOf(orderId)).toBe('INVOICED');
    // An invoiced challan can't be voided
    expect((await admin.post(`/api/challans/${ch3}/void`).set(CSRF).send({ reason: 'Too late' })).status).toBe(422);

    // Part payment, then the rest: the job turns Paid; the opening due stays owed
    await post(admin, '/api/payments', { direction: 'IN', customerId: customer, date: '2026-12-11', method: 'CASH', amount: '10000', allocations: [{ docType: 'ENG_INVOICE', docId: inv1, amount: '10000' }] });
    expect(await stateOf(orderId)).toBe('INVOICED');
    await post(admin, '/api/payments', {
      direction: 'IN',
      customerId: customer,
      date: '2026-12-12',
      method: 'BANK',
      amount: '10850',
      reference: 'DBBL-1',
      allocations: [
        { docType: 'ENG_INVOICE', docId: inv1, amount: '9350' },
        { docType: 'ENG_INVOICE', docId: inv2, amount: '1500' },
      ],
    });
    expect(await stateOf(orderId)).toBe('PAID');
    // Part of the bill paid
    await post(admin, '/api/payments', { direction: 'OUT', supplierId: supplier, date: '2026-12-12', method: 'CASH', amount: '1000', allocations: [{ docType: 'BILL', docId: bill, amount: '1000' }] });

    // Stock: switches 10 + 20 − 6 − 6 + 6 − 6 = 18; cable 50 + 5 − 5 → 48 − 30 = 18
    expect(await stockOf(sw)).toBe(18_000);
    expect(await stockOf(cable)).toBe(18_000);
    expect(await findDrift()).toEqual([]);
    expect(await stockIntegrity()).toEqual([]);

    // Ledgers: the customer owes the opening ৳2,000; we owe ৳3,000 + ৳2,200 − ৳1,000 = ৳4,200
    const customerBalance = (await Customer.findById(customer, { balance: 1 }).lean())?.balance;
    expect(customerBalance).toBe(200_000);
    expect(await ledger.balanceFromLedger('CUSTOMER', customer)).toBe(customerBalance);
    const supplierBalance = (await Supplier.findById(supplier, { balance: 1 }).lean())?.balance;
    expect(supplierBalance).toBe(420_000);
    expect(await ledger.balanceFromLedger('SUPPLIER', supplier)).toBe(supplierBalance);
  });

  it('SC-4 Manager and Employee get 403 on every Engineering business area', async () => {
    const paths = [
      '/api/products',
      '/api/opening',
      '/api/stock-receipts',
      '/api/stock-adjustments',
      '/api/customers',
      '/api/suppliers',
      '/api/customer-orders',
      '/api/challans',
      '/api/eng-invoices',
      '/api/vendor-orders',
      '/api/bills',
      '/api/payments',
      '/api/assets',
      '/api/users',
    ];
    for (const role of ['MANAGER', 'EMPLOYEE'] as const) {
      const { agent } = await loginAs(role);
      for (const path of paths) expect((await agent.get(path)).status, `${role} GET ${path}`).toBe(403);
      // M5: a Manager reads their team on /employees (hr-setup.e2e.test.ts); writes stay Admin only
      expect((await agent.post('/api/employees').set(CSRF).send({})).status, `${role} POST employee`).toBe(403);
      expect((await agent.post('/api/challans').set(CSRF).set('Idempotency-Key', key()).send({})).status, `${role} POST challan`).toBe(403);
      expect((await agent.post('/api/payments').set(CSRF).set('Idempotency-Key', key()).send({})).status, `${role} POST payment`).toBe(403);
    }
  });
});
