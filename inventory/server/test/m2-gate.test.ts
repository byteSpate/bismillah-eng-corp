import type TestAgent from 'supertest/lib/agent';
import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import { stockIntegrity } from '../src/jobs/stock-integrity';
import { Customer } from '../src/modules/customers/customer.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import { findDrift } from '../src/modules/stock/stock.service';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { CSRF, loginAs, useTestDb } from './helpers';

/**
 * The M2 gate (plan.md, M2 row): after a mixed run of every M2 document, each stock counter still
 * equals the sum of its movements (schema.md §12 rule 1) and each cached party balance equals its
 * ledger (rule 10). Plus NFR-3 (sale p95 < 1 s) and NFR-4 (PDFs < 1.5 s). The single-feature
 * cases (race test, exchange math, walk-in due, each slip) live in each feature's own tests.
 */
useTestDb();

const TODAY = todayBizDate();
let keySeq = 0;
const key = () => `m2-gate-${String(++keySeq).padStart(5, '0')}`;

async function post(agent: TestAgent, path: string, body: object, status = 201) {
  const res = await agent.post(path).set(CSRF).set('Idempotency-Key', key()).send(body);
  expect(res.status, `${path} ${JSON.stringify(res.body.error ?? null)}`).toBe(status);
  return res;
}

async function catalog(agent: TestAgent) {
  const category = await agent.post('/api/categories').set(CSRF).send({ name: 'Electrical' });
  const piece = await agent.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  return { categoryId: String(category.body.data.id), unitId: String(piece.body.data.id) };
}

async function product(agent: TestAgent, c: { categoryId: string; unitId: string }, code: string, buy: string, shop: string) {
  const res = await agent
    .post('/api/products')
    .set(CSRF)
    .send({ code, name: `Product ${code}`, categoryId: c.categoryId, unitId: c.unitId, buyPrice: buy, shopPrice: shop, wholesalePrice: shop, minStock: '0' });
  expect(res.status).toBe(201);
  return String(res.body.data.id);
}

async function stockOf(agent: TestAgent, id: string) {
  const p = (await agent.get(`/api/products/${id}`)).body.data;
  return { stock: p.stockQty, damaged: p.damagedQty };
}

describe('M2 gate', () => {
  it('SC-1 / FR-A3-05: after sales, payments, exchanges, a refund, damage, a supplier return and a void, stock and ledgers still agree', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const c = await catalog(admin);
    const lamp = await product(admin, c, 'LMP-1', '60', '100');
    const fan = await product(admin, c, 'FAN-1', '500', '800');
    const supplierId = String((await admin.post('/api/suppliers').set(CSRF).send({ name: 'Lamp Traders' })).body.data.id);
    await post(admin, '/api/purchases', {
      supplierId,
      date: TODAY,
      items: [
        { productId: lamp, qty: '10', unitCost: '60' },
        { productId: fan, qty: '5', unitCost: '500' },
      ],
      receiveNow: true,
    });
    const customerId = String((await admin.post('/api/customers').set(CSRF).send({ name: 'Karim Electric', type: 'RETAIL', phone: '01812345678' })).body.data.id);

    // A walk-in can't leave a due (plan.md M2 gate).
    const walkInDue = await admin
      .post('/api/sales')
      .set(CSRF)
      .set('Idempotency-Key', key())
      .send({ date: TODAY, customerId: null, items: [{ productId: lamp, qty: '1', unitPrice: '100' }], vatRate: '0', payments: [] });
    expect(walkInDue.status).toBe(422);

    // Sale: 3 lamps + 1 fan = 1100, 300 paid, 800 due; then 500 more by bKash.
    const sale = await post(admin, '/api/sales', {
      date: TODAY,
      customerId,
      items: [
        { productId: lamp, qty: '3', unitPrice: '100' },
        { productId: fan, qty: '1', unitPrice: '800' },
      ],
      vatRate: '0',
      payments: [{ method: 'CASH', amount: '300' }],
    });
    expect(sale.body.data).toMatchObject({ total: '1100.00', due: '800.00' });
    await post(admin, '/api/payments', {
      direction: 'IN',
      customerId,
      date: TODAY,
      method: 'BKASH',
      amount: '500',
      reference: 'TX-1',
      allocations: [{ docType: 'SALE', docId: sale.body.data.id, amount: '500' }],
    });

    // Exchange 1: a good lamp back, a fan out, the customer pays 700. Exchange 2: a faulty lamp back
    // as a refund request, which Admin approves in cash.
    const returnable = (await admin.get('/api/exchanges/returnable').query({ q: sale.body.data.saleNo })).body.data[0].lines;
    const lampLine = returnable.find((l: { product: { id: string } }) => l.product.id === lamp).saleItemId;
    await post(admin, '/api/exchanges', {
      saleId: sale.body.data.id,
      date: TODAY,
      returnLines: [{ saleItemId: lampLine, qty: '1', condition: 'GOOD' }],
      issueLines: [{ productId: fan, qty: '1', unitPrice: '800' }],
      settlement: 'CUSTOMER_PAYS',
      payments: [{ method: 'CASH', amount: '700' }],
    });
    const faulty = await post(admin, '/api/exchanges', {
      saleId: sale.body.data.id,
      date: TODAY,
      returnLines: [{ saleItemId: lampLine, qty: '1', condition: 'FAULTY', damageType: 'DEFECTIVE' }],
      settlement: 'REFUND_REQUESTED',
      reason: 'Flickers',
    });
    const refund = await admin.post(`/api/refunds/${faulty.body.data.refund.id}/approve`).set(CSRF).send({ method: 'CASH' });
    expect(refund.status).toBe(200);

    // Damage on the shelf, then both damage records go back to the supplier: the shelf damage for
    // replacement (one replaced, one switched to credit), the exchange's lamp for credit.
    const broken = await post(admin, '/api/damages', { date: TODAY, productId: lamp, qty: '2', type: 'BROKEN', reason: 'Fell off the shelf' });
    const held = (await admin.get('/api/damages').query({ state: 'HELD' })).body.data;
    expect(held).toHaveLength(2);
    const fromExchange = held.find((d: { id: string }) => d.id !== broken.body.data.id).id;
    const ret = await post(admin, '/api/supplier-returns', {
      supplierId,
      date: TODAY,
      lines: [
        { damageId: broken.body.data.id, qty: '2', resolution: 'REPLACE' },
        { damageId: fromExchange, qty: '1', resolution: 'CREDIT' },
      ],
    });
    await post(admin, `/api/supplier-returns/${ret.body.data.id}/replacements`, { date: TODAY, lines: [{ damageId: broken.body.data.id, qty: '1' }] }, 200);
    const settled = await post(admin, `/api/supplier-returns/${ret.body.data.id}/credit`, { date: TODAY, lines: [{ damageId: broken.body.data.id, qty: '1' }] }, 200);
    expect(settled.body.data.state).toBe('SETTLED');

    // A walk-in sale, then voided.
    const walkIn = await post(admin, '/api/sales', {
      date: TODAY,
      customerId: null,
      items: [{ productId: lamp, qty: '1', unitPrice: '100' }],
      vatRate: '0',
      payments: [{ method: 'CASH', amount: '100' }],
    });
    expect((await admin.post(`/api/sales/${walkIn.body.data.id}/void`).set(CSRF).send({ reason: 'Rang up twice' })).status).toBe(200);

    // Lamps: 10 − 3 sold + 1 good back − 2 broken + 1 replaced = 7 on the shelf; damaged 1 + 2 − 3 sent = 0.
    expect(await stockOf(admin, lamp)).toEqual({ stock: '7.000', damaged: '0.000' });
    // Fans: 5 − 1 sold − 1 exchanged out = 3.
    expect(await stockOf(admin, fan)).toEqual({ stock: '3.000', damaged: '0.000' });
    expect(await findDrift()).toEqual([]);
    expect(await stockIntegrity()).toEqual([]);

    // The customer owes 1100 − 300 − 500 (+700 − 700 exchange) − 100 credit + 100 refunded = 300.
    const customerBalance = (await Customer.findById(customerId, { balance: 1 }).lean())?.balance;
    expect(customerBalance).toBe(30000);
    expect(await ledger.balanceFromLedger('CUSTOMER', customerId)).toBe(customerBalance);
    // We owe the supplier 3100 − 60 credit − 60 switched to credit = 2980.
    const supplierBalance = (await Supplier.findById(supplierId, { balance: 1 }).lean())?.balance;
    expect(supplierBalance).toBe(298000);
    expect(await ledger.balanceFromLedger('SUPPLIER', supplierId)).toBe(supplierBalance);
  });
});

function p95(times: number[]): number {
  const sorted = [...times].sort((x, y) => x - y);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? Infinity;
}

describe('NFR-3 sale speed', () => {
  it('creates a 30-line sale with stock, ledger and number at p95 under 1 s', { timeout: 120_000 }, async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const c = await catalog(admin);
    const ids: string[] = [];
    for (let i = 0; i < 30; i++) ids.push(await product(admin, c, `P-${String(i).padStart(2, '0')}`, '60', '100'));
    const supplierId = String((await admin.post('/api/suppliers').set(CSRF).send({ name: 'Bulk Traders' })).body.data.id);
    await post(admin, '/api/purchases', { supplierId, date: TODAY, items: ids.map((productId) => ({ productId, qty: '1000', unitCost: '60' })), receiveNow: true });
    const customerId = String((await admin.post('/api/customers').set(CSRF).send({ name: 'Busy Customer', type: 'RETAIL', phone: '01712345678' })).body.data.id);

    const RUNS = 20;
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const t0 = performance.now();
      // 30 lines at ৳100 = 3000 + 15% VAT = 3450; 1000 paid, the rest due (a ledger entry and a receipt).
      await post(admin, '/api/sales', {
        date: TODAY,
        customerId,
        items: ids.map((productId) => ({ productId, qty: '2', unitPrice: '100' })),
        vatRate: '15',
        payments: [{ method: 'CASH', amount: '1000' }],
      });
      times.push(performance.now() - t0);
    }
    expect(p95(times), `p95 ${p95(times).toFixed(0)} ms`).toBeLessThan(1000);
    expect(await findDrift()).toEqual([]);
  });
});

describe('NFR-4 PDF speed', () => {
  it('renders every M2 document and the ledger statement in under 1.5 s', { timeout: 120_000 }, async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const c = await catalog(admin);
    const lamp = await product(admin, c, 'LMP-1', '60', '100');
    const supplierId = String((await admin.post('/api/suppliers').set(CSRF).send({ name: 'Lamp Traders' })).body.data.id);
    const purchase = await post(admin, '/api/purchases', { supplierId, date: TODAY, items: [{ productId: lamp, qty: '50', unitCost: '60' }], receiveNow: true });
    const customerId = String((await admin.post('/api/customers').set(CSRF).send({ name: 'Karim Electric', type: 'RETAIL', phone: '01812345678' })).body.data.id);
    const sale = await post(admin, '/api/sales', {
      date: TODAY,
      customerId,
      items: [{ productId: lamp, qty: '5', unitPrice: '100' }],
      vatRate: '0',
      payments: [],
    });
    const receipt = await post(admin, '/api/payments', {
      direction: 'IN',
      customerId,
      date: TODAY,
      method: 'CASH',
      amount: '500',
      allocations: [{ docType: 'SALE', docId: sale.body.data.id, amount: '500' }],
    });
    const line = (await admin.get('/api/exchanges/returnable').query({ q: sale.body.data.saleNo })).body.data[0].lines[0].saleItemId;
    const exchange = await post(admin, '/api/exchanges', {
      saleId: sale.body.data.id,
      date: TODAY,
      returnLines: [{ saleItemId: line, qty: '1', condition: 'FAULTY', damageType: 'DEFECTIVE' }],
      settlement: 'REFUND_REQUESTED',
    });
    const refund = await admin.post(`/api/refunds/${exchange.body.data.refund.id}/approve`).set(CSRF).send({ method: 'CASH' });
    const voucherId = String(refund.body.data.payment.id);
    const damage = await post(admin, '/api/damages', { date: TODAY, productId: lamp, qty: '2', type: 'BROKEN', reason: 'Dropped' });
    const ret = await post(admin, '/api/supplier-returns', { supplierId, date: TODAY, lines: [{ damageId: damage.body.data.id, qty: '2', resolution: 'REPLACE' }] });

    const paths = [
      `/api/sales/${sale.body.data.id}/pdf`,
      `/api/payments/${receipt.body.data.id}/pdf`,
      `/api/payments/${voucherId}/pdf`,
      `/api/exchanges/${exchange.body.data.id}/pdf`,
      `/api/damages/report.pdf?from=${TODAY}&to=${TODAY}`,
      `/api/supplier-returns/${ret.body.data.id}/pdf`,
      `/api/purchases/${purchase.body.data.id}/pdf`,
      `/api/customers/${customerId}/ledger.pdf`,
    ];
    for (const path of paths) {
      const times: number[] = [];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        const res = await admin.get(path);
        times.push(performance.now() - t0);
        expect(res.status, path).toBe(200);
        expect(res.headers['content-type'], path).toBe('application/pdf');
      }
      expect(Math.max(...times), `${path} max ${Math.max(...times).toFixed(0)} ms`).toBeLessThan(1500);
    }
  });
});
