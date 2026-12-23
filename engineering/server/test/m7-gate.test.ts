import type TestAgent from 'supertest/lib/agent';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import type { Role } from '@shared/enums';
import { ENG_REPORTS } from '@shared/schemas/reports';
import { stockIntegrity } from '../src/jobs/stock-integrity';
import { Customer } from '../src/modules/customers/customer.model';
import { ensureLeaveTypes } from '../src/modules/leave/leave.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import { Product } from '../src/modules/products/product.model';
import { findDrift } from '../src/modules/stock/stock.service';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { CSRF, loginAs, testApp, useTestDb } from './helpers';
import { png } from './png';
import { collectRoutes } from './route-walk';

/**
 * The M7 gate, Engineering server half (plan.md, M7 row): the role sweep over every route (payroll and
 * assets are Admin only), SC-2 under a rush of challans, SC-1 and SC-3 after a long mixed run, and
 * SC-5's A4 documents. SC-4 in full is in `m5-gate.test.ts`.
 */
useTestDb();

const TODAY = todayBizDate();
const NO_ID = '0123456789abcdef01234567';
let keySeq = 0;
const key = () => `m7-gate-${String(++keySeq).padStart(5, '0')}`;
const send = (agent: TestAgent, path: string, body: object) => agent.post(path).set(CSRF).set('Idempotency-Key', key()).send(body);

async function post(agent: TestAgent, path: string, body: object, status = 201) {
  const res = await send(agent, path, body);
  expect(res.status, `${path} ${JSON.stringify(res.body.error ?? null)}`).toBe(status);
  return res;
}
const idOf = (res: { body: { data: { id: string } } }): string => res.body.data.id;

interface OrderLine {
  id: string;
  remainingQty: string;
}
interface Order {
  id: string;
  lines: OrderLine[];
}

/** Products with stock, a customer and a supplier. */
async function site(admin: TestAgent, products: readonly { code: string; cost: string; qty: string }[]) {
  const categoryId = idOf(await admin.post('/api/categories').set(CSRF).send({ name: 'Electrical' }));
  const unitId = idOf(await admin.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false }));
  const ids: string[] = [];
  for (const p of products) ids.push(idOf(await post(admin, '/api/products', { code: p.code, name: `Product ${p.code}`, categoryId, unitId, minStock: '0' })));
  const supplierId = idOf(await post(admin, '/api/suppliers', { name: 'Switch Depot' }));
  const customerId = idOf(await post(admin, '/api/customers', { name: 'Akij Steel Ltd', type: 'CORPORATE' }));
  const receipt = await post(admin, '/api/stock-receipts', { supplierId, date: TODAY, lines: products.map((p, i) => ({ productId: ids[i], qty: p.qty, unitCost: p.cost })) });
  return { ids, supplierId, customerId, receiptId: idOf(receipt) };
}
/** A direct job for these goods and one piece of work. */
const orderBody = (customerId: string, goods: readonly { productId: string | undefined; qty: string }[]) => ({
  kind: 'DIRECT',
  customerId,
  title: 'Shed wiring',
  lines: [
    ...goods.map((g) => ({ lineType: 'GOODS', ...g, rate: '250' })),
    { lineType: 'SERVICE', description: 'Fitting work', unitLabel: 'job', qty: '1', rate: '1500' },
  ],
});
async function newOrder(admin: TestAgent, customerId: string, goods: readonly { productId: string | undefined; qty: string }[]): Promise<Order> {
  const res = await post(admin, '/api/customer-orders', orderBody(customerId, goods));
  return res.body.data as Order;
}

// ---------- the role sweep ----------

/** Who may call each route, from trd.md §6.4 and app-flow.md §2, written by hand: A Admin, M Manager, E Employee. */
const ACCESS: Record<string, string> = {
  'POST /auth/logout': 'AME',
  'GET /auth/me': 'AME',
  'POST /auth/change-password': 'AME',
  'GET /notifications': 'AME',
  'GET /notifications/unread-count': 'AME',
  'POST /notifications/read-all': 'AME',
  'POST /notifications/:id/read': 'AME',
  'GET /users': 'A',
  'POST /users': 'A',
  'GET /users/:id': 'A',
  'PATCH /users/:id': 'A',
  'POST /users/:id/reset-password': 'A',
  'GET /settings/:key': 'A',
  'PUT /settings/:key': 'A',
  'POST /settings/company/logo': 'A',
  'GET /audit-logs': 'A',
  'GET /categories': 'A',
  'POST /categories': 'A',
  'PATCH /categories/:id': 'A',
  'DELETE /categories/:id': 'A',
  'GET /units': 'A',
  'POST /units': 'A',
  'PATCH /units/:id': 'A',
  'DELETE /units/:id': 'A',
  'GET /products': 'A',
  'GET /products/lookup': 'A',
  'GET /products/export': 'A',
  'POST /products/import': 'A',
  'POST /products': 'A',
  'GET /products/:id/movements': 'A',
  'GET /products/:id': 'A',
  'PATCH /products/:id': 'A',
  'GET /opening': 'A',
  'PUT /opening': 'A',
  'GET /opening/stock-lines': 'A',
  'PUT /opening/stock-lines': 'A',
  'GET /opening/stock-lines/export': 'A',
  'POST /opening/stock-lines/import': 'A',
  'POST /opening/lock': 'A',
  'POST /opening/changes': 'A',
  'GET /stock-receipts': 'A',
  'GET /stock-receipts/:id': 'A',
  'GET /stock-receipts/:id/pdf': 'A',
  'POST /stock-receipts': 'A',
  'POST /stock-receipts/:id/void': 'A',
  'GET /stock-adjustments': 'A',
  'GET /stock-adjustments/:id': 'A',
  'POST /stock-adjustments': 'A',
  'GET /customers': 'A',
  'GET /customers/export': 'A',
  'POST /customers/import': 'A',
  'POST /customers': 'A',
  'GET /customers/:id/ledger': 'A',
  'GET /customers/:id/ledger.pdf': 'A',
  'GET /customers/:id': 'A',
  'PATCH /customers/:id': 'A',
  'GET /suppliers': 'A',
  'GET /suppliers/export': 'A',
  'POST /suppliers/import': 'A',
  'POST /suppliers': 'A',
  'GET /suppliers/:id/ledger': 'A',
  'GET /suppliers/:id': 'A',
  'PATCH /suppliers/:id': 'A',
  'GET /customer-orders': 'A',
  'POST /customer-orders': 'A',
  'GET /customer-orders/:id': 'A',
  'PATCH /customer-orders/:id': 'A',
  'GET /customer-orders/:id/pdf': 'A',
  'POST /customer-orders/:id/attachments': 'A',
  'GET /challans': 'A',
  'GET /challans/:id': 'A',
  'GET /challans/:id/pdf': 'A',
  'POST /challans': 'A',
  'POST /challans/:id/void': 'A',
  'GET /eng-invoices': 'A',
  'GET /eng-invoices/:id': 'A',
  'GET /eng-invoices/:id/pdf': 'A',
  'POST /eng-invoices': 'A',
  'POST /eng-invoices/:id/void': 'A',
  'GET /vendor-orders': 'A',
  'POST /vendor-orders': 'A',
  'GET /vendor-orders/:id': 'A',
  'PATCH /vendor-orders/:id': 'A',
  'GET /vendor-orders/:id/pdf': 'A',
  'POST /vendor-orders/:id/issue': 'A',
  'POST /vendor-orders/:id/cancel': 'A',
  'GET /bills': 'A',
  'POST /bills': 'A',
  'GET /bills/:id': 'A',
  'GET /bills/:id/pdf': 'A',
  'POST /bills/:id/attachments': 'A',
  'POST /bills/:id/void': 'A',
  'GET /payments': 'A',
  'GET /payments/dues': 'A',
  'GET /payments/customer-dues': 'A',
  'GET /payments/:id': 'A',
  'GET /payments/:id/pdf': 'A',
  'POST /payments': 'A',
  'POST /payments/:id/void': 'A',
  // A Manager reads their own team; people outside it are not found.
  'GET /employees': 'AM',
  'GET /employees/:id': 'AM',
  'POST /employees': 'A',
  'PATCH /employees/:id': 'A',
  'GET /assets': 'A',
  'GET /assets/export': 'A',
  'POST /assets/import': 'A',
  'POST /assets': 'A',
  'GET /assets/:id': 'A',
  'PATCH /assets/:id': 'A',
  'POST /assets/:id/assign': 'A',
  'POST /assets/:id/return': 'A',
  'GET /holidays': 'AME',
  'POST /holidays': 'A',
  'PATCH /holidays/:id': 'A',
  'DELETE /holidays/:id': 'A',
  'GET /attendance/me/today': 'AME',
  'POST /attendance/check-in': 'AME',
  'POST /attendance/check-out': 'AME',
  'GET /attendance': 'AME',
  'POST /attendance': 'A',
  'PATCH /attendance/:id': 'A',
  'POST /attendance/:id/approve': 'AM',
  'POST /attendance/:id/reject': 'AM',
  'POST /attendance/approve-bulk': 'AM',
  'GET /attendance/report': 'AM',
  'GET /attendance/report/export': 'AM',
  'GET /leave-types': 'AME',
  'PUT /leave-types/:id': 'A',
  'GET /leave-balances/me': 'AME',
  'GET /leave-balances': 'AM',
  'GET /leave-requests': 'AME',
  'GET /leave-requests/preview': 'AME',
  'POST /leave-requests': 'AME',
  'POST /leave-requests/:id/approve': 'AM',
  'POST /leave-requests/:id/reject': 'AM',
  'POST /leave-requests/:id/cancel': 'AME',
  'GET /leave-calendar': 'AM',
  'GET /salary-structures': 'A',
  'GET /salary-structures/:employeeId': 'A',
  'PUT /salary-structures/:employeeId': 'A',
  'GET /payroll-runs': 'A',
  'POST /payroll-runs': 'A',
  'GET /payroll-runs/:id': 'A',
  'PATCH /payroll-runs/:id/lines/:employeeId': 'A',
  'POST /payroll-runs/:id/regenerate': 'A',
  'POST /payroll-runs/:id/approve': 'A',
  'POST /payroll-runs/:id/mark-paid': 'A',
  'GET /payroll-runs/:id/pay-sheet.pdf': 'A',
  'GET /payroll-runs/:id/payslips.pdf': 'A',
  'GET /payroll-runs/:id/export.xlsx': 'A',
  'GET /expense-categories': 'A',
  'POST /expense-categories': 'A',
  'PATCH /expense-categories/:id': 'A',
  'GET /expenses': 'A',
  'GET /expenses/:id': 'A',
  'POST /expenses': 'A',
  'POST /expenses/:id/void': 'A',
  'GET /dashboard': 'A',
  'GET /reports/:name': 'A',
  'GET /reports/:name/export': 'A',
  // Reached by everyone; what the file belongs to decides (settings.e2e.test.ts, customer-orders.e2e.test.ts).
  'GET /files/:id': 'AME',
};
const LETTER: Record<Role, string> = { ADMIN: 'A', MANAGER: 'M', EMPLOYEE: 'E' };

function call(agent: TestAgent, route: string, csrf = true) {
  const [method = '', pattern = ''] = route.split(' ');
  const path = pattern.replace(':id', NO_ID).replace(':employeeId', NO_ID).replace(':key', 'company').replace(':name', 'receivables');
  const url = `/api${path}`;
  switch (method) {
    case 'GET':
      return agent.get(url);
    case 'POST':
      return csrf ? send(agent, url, {}) : agent.post(url).send({});
    case 'PUT':
      return csrf ? agent.put(url).set(CSRF).send({}) : agent.put(url).send({});
    case 'PATCH':
      return csrf ? agent.patch(url).set(CSRF).send({}) : agent.patch(url).send({});
    case 'DELETE':
      return csrf ? agent.delete(url).set(CSRF) : agent.delete(url);
    default:
      throw new Error(`no call for ${route}`);
  }
}

describe('M7 role sweep', () => {
  const guarded = Object.keys(ACCESS);

  it('the access table lists exactly the routes the app serves', () => {
    const served = collectRoutes(testApp())
      .filter((r) => !r.isPublic)
      .map((r) => `${r.method} ${r.path}`);
    expect([...served].sort()).toEqual([...guarded].sort());
  });

  it('nobody gets in without a login, and no change goes through without the CSRF header', async () => {
    const stranger = request.agent(testApp());
    for (const route of guarded) expect((await call(stranger, route)).status, route).toBe(401);
    const { agent: admin } = await loginAs('ADMIN');
    for (const route of guarded.filter((r) => !r.startsWith('GET '))) {
      expect((await call(admin, route, false)).status, `${route} without the header`).toBe(403);
    }
  });

  for (const role of ['ADMIN', 'MANAGER', 'EMPLOYEE'] as const) {
    it(`${role} reaches exactly the routes the docs give the role`, async () => {
      const { agent } = await loginAs(role);
      // Logging out ends the session, so it goes last.
      const routes = [...guarded.filter((r) => r !== 'POST /auth/logout'), 'POST /auth/logout'];
      for (const route of routes) {
        const res = await call(agent, route);
        const allowed = ACCESS[route]?.includes(LETTER[role]);
        if (allowed) expect([401, 403, 500], `${role} ${route} → ${res.status}`).not.toContain(res.status);
        else expect(res.status, `${role} ${route}`).toBe(403);
      }
    });
  }

  it('payroll, salaries and assets answer no one but an Admin', () => {
    const adminOnly = guarded.filter((r) => /\/(payroll-runs|salary-structures|assets)/.test(r));
    expect(adminOnly.length).toBeGreaterThan(20);
    for (const route of adminOnly) expect(ACCESS[route], route).toBe('A');
  });
});

// ---------- SC-2 ----------

describe('SC-2 no challan can push stock below zero', () => {
  it('five jobs delivering at once: as many challans go through as there is stock, and the rest are refused', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { ids, customerId } = await site(admin, [{ code: 'SW', cost: '60', qty: '12' }]);
    const orders: Order[] = [];
    for (let i = 0; i < 5; i++) orders.push(await newOrder(admin, customerId, [{ productId: ids[0], qty: '5' }]));
    // Three rounds of five for 12 in stock: 5, 5, then 2 of 5.
    const outcomes: number[][] = [];
    for (let round = 0; round < 3; round++) {
      const results = await Promise.all(orders.map((o) => send(admin, '/api/challans', { orderId: o.id, date: TODAY, lines: [{ orderLineId: o.lines[0]?.id, qty: '1' }] })));
      for (const r of results) if (r.status !== 201) expect(r.body.error.code).toBe('INSUFFICIENT_STOCK');
      outcomes.push(results.map((r) => r.status).sort());
    }
    expect(outcomes).toEqual([
      [201, 201, 201, 201, 201],
      [201, 201, 201, 201, 201],
      [201, 201, 409, 409, 409],
    ]);
    expect((await admin.get(`/api/products/${ids[0] ?? ''}`)).body.data.stockQty).toBe('0.000');
    expect(await findDrift()).toEqual([]);
  });

  it('a challan and the void of the receipt that brought the same last piece: one gets it', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { ids, customerId, receiptId } = await site(admin, [{ code: 'SW', cost: '60', qty: '1' }]);
    const order = await newOrder(admin, customerId, [{ productId: ids[0], qty: '1' }]);
    const results = await Promise.all([
      send(admin, '/api/challans', { orderId: order.id, date: TODAY, lines: [{ orderLineId: order.lines[0]?.id, qty: '1' }] }),
      send(admin, `/api/stock-receipts/${receiptId}/void`, { reason: 'Entered twice' }),
    ]);
    const refused = results.filter((r) => r.status >= 300);
    expect(refused.map((r): unknown[] => [r.status, r.body.error.code]), JSON.stringify(results.map((r) => r.status))).toEqual([[409, 'INSUFFICIENT_STOCK']]);
    expect((await admin.get(`/api/products/${ids[0] ?? ''}`)).body.data.stockQty).toBe('0.000');
    expect(await findDrift()).toEqual([]);
  });
});

// ---------- SC-1, SC-3 ----------

/** A small repeatable random source (mulberry32), so a failure can be run again. */
function random(seed: number): (below: number) => number {
  let a = seed;
  return (below) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below);
  };
}

describe('SC-1 and SC-3 after a long mixed run', () => {
  it('stock equals its movements and every balance equals its ledger, at every checkpoint', { timeout: 180_000 }, async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { ids, supplierId, customerId } = await site(admin, [
      { code: 'SW', cost: '60', qty: '20' },
      { code: 'FAN', cost: '500', qty: '8' },
      { code: 'CBL', cost: '33.33', qty: '30' },
    ]);
    const rnd = random(20261223);
    const pick = <T>(list: readonly T[]): T | undefined => list[rnd(list.length)];
    const made: Record<'stock-receipts' | 'challans' | 'eng-invoices' | 'bills' | 'payments', string[]> = { 'stock-receipts': [], challans: [], 'eng-invoices': [], bills: [], payments: [] };
    const orders: Order[] = [];
    const orderOfChallan = new Map<string, string>();
    const vendorOrders: { id: string; productId: string | undefined }[] = [];
    const counts: Record<string, number> = {};
    /** What is still owed on a random invoice or bill, or undefined when there is nothing to pay. */
    const dueOn = async (kind: 'eng-invoices' | 'bills'): Promise<{ id: string; pay: string } | undefined> => {
      const id = pick(made[kind]);
      const doc = id ? (await admin.get(`/api/${kind}/${id}`)).body.data : undefined;
      if (!id || doc.status !== 'ACTIVE' || Number(doc.due) <= 0) return undefined;
      return { id, pay: rnd(2) ? String(doc.due) : (Number(doc.due) / 2).toFixed(2) };
    };

    const steps: Record<string, () => Promise<{ status: number; body: { error?: unknown } } | undefined>> = {
      order: async () => {
        const res = await send(admin, '/api/customer-orders', orderBody(customerId, [{ productId: pick(ids), qty: String(2 + rnd(6)) }]));
        if (res.status === 201) orders.push(res.body.data as Order);
        return res;
      },
      challan: async () => {
        const order = pick(orders);
        if (!order) return undefined;
        const res = await send(admin, '/api/challans', { orderId: order.id, date: TODAY, lines: [{ orderLineId: order.lines[0]?.id, qty: String(1 + rnd(3)) }] });
        if (res.status === 201) {
          made.challans.push(idOf(res));
          orderOfChallan.set(idOf(res), order.id);
        }
        return res;
      },
      invoice: async () => {
        // The page offers only challans that are not on an invoice yet; another one is a bad request.
        const open = (await admin.get('/api/challans').query({ status: 'ACTIVE', invoiced: 'false', limit: 100 })).body.data as { id: string }[];
        const challanId = pick(open)?.id;
        if (!challanId) return undefined;
        const res = await send(admin, '/api/eng-invoices', { orderId: orderOfChallan.get(challanId), date: TODAY, challanIds: [challanId], serviceLines: [], discount: '0', vatRate: rnd(2) ? '15' : '0' });
        if (res.status === 201) made['eng-invoices'].push(idOf(res));
        return res;
      },
      goodsIn: async () => {
        const res = await send(admin, '/api/stock-receipts', { supplierId, date: TODAY, lines: [{ productId: pick(ids), qty: String(1 + rnd(6)), unitCost: `${String(40 + rnd(60))}.${String(10 + rnd(89))}` }] });
        if (res.status === 201) made['stock-receipts'].push(idOf(res));
        return res;
      },
      issuePo: async () => {
        const productId = pick(ids);
        const res = await send(admin, '/api/vendor-orders', { supplierId, date: TODAY, lines: [{ lineType: 'GOODS', productId, qty: '4', rate: '70' }], vatAmount: '0' });
        if (res.status !== 201) return res;
        vendorOrders.push({ id: idOf(res), productId });
        return send(admin, `/api/vendor-orders/${idOf(res)}/issue`, {});
      },
      goodsInOnPo: async () => {
        const po = pick(vendorOrders);
        if (!po) return undefined;
        // Asking for more than the PO has left is a bad request; a void can open it again.
        const line = (await admin.get(`/api/vendor-orders/${po.id}`)).body.data.lines[0] as { qty: string; receivedQty: string };
        if (Number(line.qty) - Number(line.receivedQty) < 2) return undefined;
        const res = await send(admin, '/api/stock-receipts', { vendorOrderId: po.id, date: TODAY, lines: [{ productId: po.productId, qty: '2', unitCost: '70' }] });
        if (res.status === 201) made['stock-receipts'].push(idOf(res));
        return res;
      },
      bill: async () => {
        const res = await send(admin, '/api/bills', { supplierId, date: TODAY, lines: [{ description: 'Crane hire', qty: '1', rate: String(200 + rnd(800)) }], vatAmount: '0' });
        if (res.status === 201) made.bills.push(idOf(res));
        return res;
      },
      receipt: async () => {
        const due = rnd(3) ? await dueOn('eng-invoices') : undefined;
        const res = await send(admin, '/api/payments', {
          direction: 'IN',
          customerId,
          date: TODAY,
          method: 'CASH',
          amount: due?.pay ?? String(10 + rnd(200)),
          allocations: due ? [{ docType: 'ENG_INVOICE', docId: due.id, amount: due.pay }] : [],
        });
        if (res.status === 201) made.payments.push(idOf(res));
        return res;
      },
      paySupplier: async () => {
        const due = rnd(3) ? await dueOn('bills') : undefined;
        const res = await send(admin, '/api/payments', {
          direction: 'OUT',
          supplierId,
          date: TODAY,
          method: 'CASH',
          amount: due?.pay ?? String(10 + rnd(300)),
          allocations: due ? [{ docType: 'BILL', docId: due.id, amount: due.pay }] : [],
        });
        if (res.status === 201) made.payments.push(idOf(res));
        return res;
      },
      adjust: () => send(admin, '/api/stock-adjustments', { date: TODAY, reason: 'Shelf count', lines: [{ productId: pick(ids), countedQty: String(rnd(25)) }] }),
      voidOne: async () => {
        const kind = pick(['stock-receipts', 'challans', 'eng-invoices', 'bills', 'payments'] as const) ?? 'challans';
        const id = pick(made[kind]);
        return id ? send(admin, `/api/${kind}/${id}/void`, { reason: 'Entered twice' }) : undefined;
      },
    };
    const names = ['order', 'order', 'challan', 'challan', 'challan', 'invoice', 'invoice', 'goodsIn', 'issuePo', 'goodsInOnPo', 'bill', 'receipt', 'receipt', 'paySupplier', 'adjust', 'voidOne', 'voidOne'];

    const check = async (at: number): Promise<void> => {
      expect(await findDrift(), `drift after step ${at}`).toEqual([]);
      const customer = await Customer.findById(customerId, { balance: 1 }).lean();
      const supplier = await Supplier.findById(supplierId, { balance: 1 }).lean();
      expect(await ledger.balanceFromLedger('CUSTOMER', customerId), `customer after step ${at}`).toBe(customer?.balance);
      expect(await ledger.balanceFromLedger('SUPPLIER', supplierId), `supplier after step ${at}`).toBe(supplier?.balance);
      expect(await Product.countDocuments({ stockQty: { $lt: 0 } }), `below zero after step ${at}`).toBe(0);
    };

    for (let i = 1; i <= 160; i++) {
      const name = pick(names) ?? 'order';
      const res = await steps[name]?.();
      if (res) {
        // Refusals are part of the run (no stock, voided already, on an invoice); a crash or a bad request is not.
        expect([200, 201, 409, 422], `step ${i} ${name} → ${res.status} ${JSON.stringify(res.body.error ?? null)}`).toContain(res.status);
        if (res.status < 300) counts[name] = (counts[name] ?? 0) + 1;
      }
      if (i % 20 === 0) await check(i);
    }
    // Every kind of step went through at least once, or the run proved less than it says.
    expect(Object.keys(counts).sort()).toEqual([...new Set(names)].sort());
    expect(await stockIntegrity()).toEqual([]);

    // The statements people read end on the same balances.
    for (const [kind, id] of [
      ['customers', customerId],
      ['suppliers', supplierId],
    ] as const) {
      const view = (await admin.get(`/api/${kind}/${id}/ledger`).query({ from: TODAY, to: TODAY })).body.data;
      const party = (await admin.get(`/api/${kind}/${id}`)).body.data;
      expect(view.closingBalance, kind).toBe(party.balance);
    }
  });
});

// ---------- SC-5 ----------

describe('SC-5 documents', () => {
  it('every printed document and report is A4 with the company logo', { timeout: 120_000 }, async () => {
    const { agent: admin } = await loginAs('ADMIN');
    await ensureLeaveTypes();
    const { ids, supplierId, customerId, receiptId } = await site(admin, [{ code: 'SW', cost: '60', qty: '50' }]);
    const order = await newOrder(admin, customerId, [{ productId: ids[0], qty: '5' }]);
    const challan = await post(admin, '/api/challans', { orderId: order.id, date: TODAY, lines: [{ orderLineId: order.lines[0]?.id, qty: '5' }] });
    const invoice = await post(admin, '/api/eng-invoices', { orderId: order.id, date: TODAY, challanIds: [idOf(challan)], serviceLines: [], discount: '0', vatRate: '15' });
    const po = await post(admin, '/api/vendor-orders', { supplierId, date: TODAY, lines: [{ lineType: 'GOODS', productId: ids[0], qty: '4', rate: '70' }], vatAmount: '0' });
    const bill = await post(admin, '/api/bills', { supplierId, date: TODAY, lines: [{ description: 'Crane hire', qty: '1', rate: '800' }], vatAmount: '0' });
    const receipt = await post(admin, '/api/payments', { direction: 'IN', customerId, date: TODAY, method: 'CASH', amount: '100', allocations: [] });
    const voucher = await post(admin, '/api/payments', { direction: 'OUT', supplierId, date: TODAY, method: 'CASH', amount: '100', allocations: [] });
    const employeeId = idOf(
      await post(admin, '/api/employees', {
        name: 'Rafiq Hasan',
        phone: '01710000001',
        designation: 'Technician',
        workUnit: 'ENGINEERING',
        employmentType: 'PERMANENT',
        gender: 'MALE',
        joinDate: '2025-01-01',
      }),
    );
    const salary = await admin.put(`/api/salary-structures/${employeeId}`).set(CSRF).send({ basic: '20000', effectiveFrom: '2025-01-01', components: [] });
    expect(salary.status).toBe(200);
    const month = TODAY.slice(0, 7);
    const run = await post(admin, '/api/payroll-runs', { month });

    const upload = await admin.post('/api/settings/company/logo').set(CSRF).attach('file', png(96, 48), 'logo.png');
    expect(upload.status, JSON.stringify(upload.body.error ?? null)).toBe(200);

    const range = `from=${TODAY}&to=${TODAY}`;
    const files: Record<string, string[]> = {
      'GET /customer-orders/:id/pdf': [`/customer-orders/${order.id}/pdf`],
      'GET /challans/:id/pdf': [`/challans/${idOf(challan)}/pdf`],
      'GET /eng-invoices/:id/pdf': [`/eng-invoices/${idOf(invoice)}/pdf`],
      'GET /vendor-orders/:id/pdf': [`/vendor-orders/${idOf(po)}/pdf`],
      'GET /bills/:id/pdf': [`/bills/${idOf(bill)}/pdf`],
      'GET /payments/:id/pdf': [`/payments/${idOf(receipt)}/pdf`, `/payments/${idOf(voucher)}/pdf`],
      'GET /stock-receipts/:id/pdf': [`/stock-receipts/${receiptId}/pdf`],
      'GET /customers/:id/ledger.pdf': [`/customers/${customerId}/ledger.pdf`],
      'GET /payroll-runs/:id/pay-sheet.pdf': [`/payroll-runs/${idOf(run)}/pay-sheet.pdf`],
      'GET /payroll-runs/:id/payslips.pdf': [`/payroll-runs/${idOf(run)}/payslips.pdf`],
    };
    // A new PDF route has to be added here.
    const served = collectRoutes(testApp()).filter((r) => r.path.endsWith('pdf')).map((r) => `${r.method} ${r.path}`);
    expect(served.sort()).toEqual(Object.keys(files).sort());

    const reports = [...ENG_REPORTS.map((name) => `/reports/${name}/export?format=pdf&${range}`), `/attendance/report/export?format=pdf&month=${month}`];
    for (const path of [...Object.values(files).flat(), ...reports]) {
      const res = await admin.get(`/api${path}`).buffer(true).parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => {
          done(null, Buffer.concat(chunks));
        });
      });
      expect(res.status, path).toBe(200);
      const pdf = (res.body as Buffer).toString('latin1');
      const boxes = [...pdf.matchAll(/\/MediaBox \[([^\]]+)\]/g)].map((m) => m[1]);
      expect(boxes.length, path).toBeGreaterThan(0);
      expect([...new Set(boxes)], path).toEqual(['0 0 595.28 841.89']);
      expect(pdf, `${path} has the logo`).toMatch(/\/Subtype \/Image[^>]*\/Width 96\s*\/Height 48/);
    }
  });
});
