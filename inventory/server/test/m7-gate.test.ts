import type TestAgent from 'supertest/lib/agent';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import type { Role } from '@shared/enums';
import { INV_REPORTS } from '@shared/schemas/reports';
import { stockIntegrity } from '../src/jobs/stock-integrity';
import { Customer } from '../src/modules/customers/customer.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import { Product } from '../src/modules/products/product.model';
import { findDrift } from '../src/modules/stock/stock.service';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { CSRF, loginAs, testApp, useTestDb } from './helpers';
import { png } from './png';
import { collectRoutes } from './route-walk';

/**
 * The M7 gate, Inventory server half (plan.md, M7 row): the role sweep over every route, SC-2 under a
 * rush at the counters, SC-1 and SC-3 after a long mixed run, and SC-5's A4 documents.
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

async function shop(admin: TestAgent, products: readonly { code: string; cost: string; price: string; qty: string }[]) {
  const categoryId = idOf(await admin.post('/api/categories').set(CSRF).send({ name: 'Electrical' }));
  const unitId = idOf(await admin.post('/api/units').set(CSRF).send({ name: 'Piece', shortName: 'pc', allowDecimals: false }));
  const ids: string[] = [];
  for (const p of products) {
    const made = await post(admin, '/api/products', {
      code: p.code,
      name: `Product ${p.code}`,
      categoryId,
      unitId,
      buyPrice: p.cost,
      shopPrice: p.price,
      wholesalePrice: p.price,
      minStock: '0',
    });
    ids.push(idOf(made));
  }
  const supplierId = idOf(await post(admin, '/api/suppliers', { name: 'Lamp Traders' }));
  const customerId = idOf(await post(admin, '/api/customers', { name: 'Karim Electric', type: 'RETAIL', phone: '01812345678' }));
  const purchase = await post(admin, '/api/purchases', {
    supplierId,
    date: TODAY,
    items: products.map((p, i) => ({ productId: ids[i], qty: p.qty, unitCost: p.cost })),
    receiveNow: true,
  });
  return { ids, supplierId, customerId, purchaseId: idOf(purchase) };
}

// ---------- the role sweep ----------

/** Who may call each route, from trd.md §6.4 and app-flow.md §2, written by hand: A Admin, M Manager, S Showroom staff. */
const ACCESS: Record<string, string> = {
  'POST /auth/logout': 'AMS',
  'GET /auth/me': 'AMS',
  'POST /auth/change-password': 'AMS',
  'GET /notifications': 'AMS',
  'GET /notifications/unread-count': 'AMS',
  'POST /notifications/read-all': 'AMS',
  'POST /notifications/:id/read': 'AMS',
  'GET /users': 'A',
  'POST /users': 'A',
  'GET /users/:id': 'A',
  'PATCH /users/:id': 'A',
  'POST /users/:id/reset-password': 'A',
  'GET /settings/:key': 'A',
  'PUT /settings/:key': 'A',
  'POST /settings/company/logo': 'A',
  'GET /audit-logs': 'A',
  'GET /categories': 'AMS',
  'POST /categories': 'AM',
  'PATCH /categories/:id': 'AM',
  'DELETE /categories/:id': 'AM',
  'GET /units': 'AMS',
  'POST /units': 'AM',
  'PATCH /units/:id': 'AM',
  'DELETE /units/:id': 'AM',
  'GET /products': 'AMS',
  'GET /products/lookup': 'AMS',
  'GET /products/export': 'AM',
  'POST /products/import': 'AM',
  'POST /products': 'AM',
  'GET /products/:id/movements': 'AM',
  'GET /products/:id': 'AMS',
  'PATCH /products/:id': 'AM',
  'GET /customers': 'AMS',
  'GET /customers/export': 'AM',
  'POST /customers/import': 'AM',
  'POST /customers': 'AMS',
  'GET /customers/:id/ledger': 'AMS',
  'GET /customers/:id/ledger.pdf': 'AM',
  'GET /customers/:id': 'AMS',
  'PATCH /customers/:id': 'AM',
  'GET /suppliers': 'AMS',
  'GET /suppliers/export': 'AM',
  'POST /suppliers/import': 'AM',
  'POST /suppliers': 'AM',
  'GET /suppliers/:id/ledger': 'AM',
  'GET /suppliers/:id': 'AMS',
  'PATCH /suppliers/:id': 'AM',
  'GET /opening': 'A',
  'PUT /opening': 'A',
  'GET /opening/stock-lines': 'A',
  'PUT /opening/stock-lines': 'A',
  'GET /opening/stock-lines/export': 'A',
  'POST /opening/stock-lines/import': 'A',
  'POST /opening/lock': 'A',
  'POST /opening/changes': 'A',
  'GET /purchases': 'AMS',
  'GET /purchases/pending': 'AM',
  'GET /purchases/:id': 'AMS',
  'GET /purchases/:id/pdf': 'AMS',
  'POST /purchases': 'AM',
  'POST /purchases/:id/receipts': 'AM',
  'POST /purchases/:id/void': 'A',
  'GET /sales': 'AMS',
  'GET /sales/today-summary': 'AMS',
  'GET /sales/pos-config': 'AMS',
  'GET /sales/:id': 'AMS',
  'GET /sales/:id/pdf': 'AMS',
  'POST /sales': 'AMS',
  'POST /sales/:id/void': 'A',
  'GET /damages': 'AM',
  'GET /damages/report.pdf': 'AM',
  'GET /damages/:id': 'AM',
  'POST /damages': 'AMS',
  'POST /damages/:id/write-off': 'A',
  'POST /damages/:id/restore': 'A',
  'GET /supplier-returns': 'AM',
  'GET /supplier-returns/:id': 'AM',
  'GET /supplier-returns/:id/pdf': 'AM',
  'POST /supplier-returns': 'AM',
  'POST /supplier-returns/:id/replacements': 'AM',
  'POST /supplier-returns/:id/credit': 'AM',
  'POST /supplier-returns/:id/void': 'A',
  'GET /exchanges': 'AMS',
  'GET /exchanges/returnable': 'AMS',
  'GET /exchanges/:id': 'AMS',
  'GET /exchanges/:id/pdf': 'AMS',
  'POST /exchanges': 'AMS',
  'POST /exchanges/:id/void': 'A',
  'GET /refunds': 'AMS',
  'GET /refunds/:id': 'AMS',
  'POST /refunds': 'AMS',
  'POST /refunds/:id/approve': 'A',
  'POST /refunds/:id/reject': 'A',
  // Money out is Admin and Manager: the service refuses staff `direction=OUT` (checked below).
  'GET /payments': 'AMS',
  'GET /payments/dues': 'AM',
  'GET /payments/customer-dues': 'AMS',
  'GET /payments/:id': 'AMS',
  'GET /payments/:id/pdf': 'AMS',
  'POST /payments': 'AMS',
  'POST /payments/:id/void': 'A',
  'GET /stock-adjustments': 'A',
  'GET /stock-adjustments/:id': 'A',
  'POST /stock-adjustments': 'A',
  'GET /expense-categories': 'AM',
  'POST /expense-categories': 'AM',
  'PATCH /expense-categories/:id': 'AM',
  'GET /expenses': 'AM',
  'GET /expenses/:id': 'AM',
  'POST /expenses': 'AM',
  'POST /expenses/:id/void': 'A',
  'GET /dashboard': 'AMS',
  'GET /reports/daily/export': 'AMS',
  'GET /reports/daily': 'AMS',
  'GET /reports/:name/export': 'AM',
  'GET /reports/:name': 'AM',
  // Reached by everyone; what the file belongs to decides (the logo: Admin, settings.e2e.test.ts).
  'GET /files/:id': 'AMS',
};
const LETTER: Record<Role, string> = { ADMIN: 'A', MANAGER: 'M', SHOWROOM_STAFF: 'S' };

function call(agent: TestAgent, route: string, csrf = true) {
  const [method = '', pattern = ''] = route.split(' ');
  const path = pattern.replace(':id', NO_ID).replace(':key', 'company').replace(':name', 'sales');
  const url = `/api${path}${route === 'GET /payments' ? '?direction=IN' : ''}`;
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

  for (const role of ['ADMIN', 'MANAGER', 'SHOWROOM_STAFF'] as const) {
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

  it('Showroom staff get no money going out and no cost on what they sell', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { ids, supplierId, customerId, purchaseId } = await shop(admin, [{ code: 'LMP', cost: '61.37', price: '100', qty: '10' }]);
    const paid = await post(admin, '/api/payments', {
      direction: 'OUT',
      supplierId,
      date: TODAY,
      method: 'CASH',
      amount: '100',
      allocations: [{ docType: 'PURCHASE', docId: purchaseId, amount: '100' }],
    });
    const { agent: staff } = await loginAs('SHOWROOM_STAFF');
    expect((await staff.get('/api/payments?direction=OUT')).status).toBe(403);
    expect((await staff.get(`/api/payments/${idOf(paid)}`)).status).toBe(403);
    expect((await staff.get(`/api/payments/${idOf(paid)}/pdf`)).status).toBe(403);
    expect((await send(staff, '/api/payments', { direction: 'OUT', supplierId, date: TODAY, method: 'CASH', amount: '1', allocations: [] })).status).toBe(403);

    const sale = await post(staff, '/api/sales', {
      date: TODAY,
      customerId,
      items: [{ productId: ids[0], qty: '1', unitPrice: '100' }],
      vatRate: '0',
      payments: [{ method: 'CASH', amount: '100' }],
    });
    const seen = [
      sale,
      await staff.get('/api/products'),
      await staff.get(`/api/products/${ids[0] ?? ''}`),
      await staff.get('/api/products/lookup?q=LMP'),
      await staff.get('/api/sales'),
      await staff.get(`/api/sales/${idOf(sale)}`),
      await staff.get(`/api/exchanges/returnable?q=${String(sale.body.data.saleNo)}`),
      await staff.get('/api/dashboard'),
      await staff.get(`/api/reports/daily?date=${TODAY}`),
    ];
    for (const res of seen) {
      expect(res.status).toBeLessThan(300);
      expect(JSON.stringify(res.body), res.request.url).not.toContain('61.37');
    }
    // The purchase cost is there for those who may see it.
    expect(JSON.stringify((await admin.get(`/api/products/${ids[0] ?? ''}`)).body)).toContain('61.37');
  });
});

// ---------- SC-2 ----------

describe('SC-2 no sale can push stock below zero', () => {
  it('five counters at once: as many sales go through as there is stock, and the rest are refused', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { ids } = await shop(admin, [{ code: 'LMP', cost: '60', price: '100', qty: '12' }]);
    const counters = await Promise.all(Array.from({ length: 5 }, () => loginAs('SHOWROOM_STAFF')));
    const buy = (agent: TestAgent) =>
      send(agent, '/api/sales', {
        date: TODAY,
        customerId: null,
        items: [{ productId: ids[0], qty: '1', unitPrice: '100' }],
        vatRate: '0',
        payments: [{ method: 'CASH', amount: '100' }],
      });
    // Three rounds of five for 12 in stock: 5, 5, then 2 of 5.
    const outcomes: number[][] = [];
    for (let round = 0; round < 3; round++) {
      const results = await Promise.all(counters.map((c) => buy(c.agent)));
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

  it('a sale, a damage report and an exchange after the same last piece: one gets it', async () => {
    const { agent: admin } = await loginAs('ADMIN');
    const { ids } = await shop(admin, [
      { code: 'LMP', cost: '60', price: '100', qty: '1' },
      { code: 'FAN', cost: '60', price: '100', qty: '5' },
    ]);
    const [lamp, fan] = ids;
    const cash = [{ method: 'CASH', amount: '100' }];
    const sold = await post(admin, '/api/sales', { date: TODAY, customerId: null, items: [{ productId: fan, qty: '1', unitPrice: '100' }], vatRate: '0', payments: cash });
    const line = (await admin.get('/api/exchanges/returnable').query({ q: sold.body.data.saleNo })).body.data[0].lines[0].saleItemId;
    const results = await Promise.all([
      send(admin, '/api/sales', { date: TODAY, customerId: null, items: [{ productId: lamp, qty: '1', unitPrice: '100' }], vatRate: '0', payments: cash }),
      send(admin, '/api/damages', { date: TODAY, productId: lamp, qty: '1', type: 'BROKEN', reason: 'Dropped' }),
      send(admin, '/api/exchanges', {
        saleId: idOf(sold),
        date: TODAY,
        returnLines: [{ saleItemId: line, qty: '1', condition: 'GOOD' }],
        issueLines: [{ productId: lamp, qty: '1', unitPrice: '100' }],
        settlement: 'EVEN',
      }),
    ]);
    expect(results.map((r) => r.status).sort(), JSON.stringify(results.map((r): unknown => r.body.error))).toEqual([201, 409, 409]);
    expect((await admin.get(`/api/products/${lamp ?? ''}`)).body.data.stockQty).toBe('0.000');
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
    const { ids, supplierId, customerId } = await shop(admin, [
      { code: 'LMP', cost: '60', price: '100', qty: '20' },
      { code: 'FAN', cost: '500', price: '800', qty: '8' },
      { code: 'CBL', cost: '33.33', price: '50', qty: '30' },
    ]);
    const rnd = random(20261223);
    const pick = <T>(list: readonly T[]): T | undefined => list[rnd(list.length)];
    const made: Record<'sales' | 'purchases' | 'payments' | 'exchanges' | 'damages', string[]> = { sales: [], purchases: [], payments: [], exchanges: [], damages: [] };
    const saleNos = new Map<string, string>();
    const counts: Record<string, number> = {};

    const steps: Record<string, () => Promise<{ status: number; body: { error?: unknown } } | undefined>> = {
      sale: async () => {
        const named = rnd(3) > 0;
        const productId = pick(ids);
        const price = productId === ids[1] ? '800' : '100';
        const qty = 1 + rnd(4);
        const total = Number(price) * qty;
        const res = await send(admin, '/api/sales', {
          date: TODAY,
          customerId: named ? customerId : null,
          items: [{ productId, qty: String(qty), unitPrice: price }],
          vatRate: '0',
          payments: [{ method: 'CASH', amount: String(named ? Math.ceil(total / 2) : total) }],
          confirmOverLimit: true,
        });
        if (res.status === 201) {
          made.sales.push(idOf(res));
          saleNos.set(idOf(res), String(res.body.data.saleNo));
        }
        return res;
      },
      purchase: async () => {
        const res = await send(admin, '/api/purchases', {
          supplierId,
          date: TODAY,
          items: [{ productId: pick(ids), qty: String(1 + rnd(6)), unitCost: `${40 + rnd(60)}.${10 + rnd(89)}` }],
          receiveNow: true,
        });
        if (res.status === 201) made.purchases.push(idOf(res));
        return res;
      },
      receipt: async () => {
        const res = await send(admin, '/api/payments', { direction: 'IN', customerId, date: TODAY, method: 'BKASH', amount: String(10 + rnd(200)), reference: 'TX', allocations: [] });
        if (res.status === 201) made.payments.push(idOf(res));
        return res;
      },
      paySupplier: async () => {
        const res = await send(admin, '/api/payments', { direction: 'OUT', supplierId, date: TODAY, method: 'BANK', amount: String(10 + rnd(300)), reference: 'CHQ', allocations: [] });
        if (res.status === 201) made.payments.push(idOf(res));
        return res;
      },
      damage: async () => {
        const res = await send(admin, '/api/damages', { date: TODAY, productId: pick(ids), qty: '1', type: 'BROKEN', reason: 'Dropped' });
        if (res.status === 201) made.damages.push(idOf(res));
        return res;
      },
      settleDamage: async () => {
        const id = pick(made.damages);
        if (!id) return undefined;
        return rnd(2) ? send(admin, `/api/damages/${id}/write-off`, { reason: 'Scrap' }) : send(admin, `/api/damages/${id}/restore`, {});
      },
      exchange: async () => {
        const id = pick(made.sales);
        const found = id ? (await admin.get('/api/exchanges/returnable').query({ q: saleNos.get(id) })).body.data[0] : undefined;
        if (!found) return undefined;
        const line = found.lines[0];
        const faulty = rnd(2) === 1;
        const res = await send(admin, '/api/exchanges', {
          saleId: id,
          date: TODAY,
          returnLines: [{ saleItemId: line.saleItemId, qty: '1', condition: faulty ? 'FAULTY' : 'GOOD', ...(faulty ? { damageType: 'DEFECTIVE' } : {}) }],
          issueLines: [{ productId: line.product.id, qty: '1', unitPrice: line.unitPrice }],
          settlement: 'EVEN',
        });
        if (res.status === 201) made.exchanges.push(idOf(res));
        return res;
      },
      adjust: () => send(admin, '/api/stock-adjustments', { date: TODAY, reason: 'Shelf count', lines: [{ productId: pick(ids), countedQty: String(rnd(25)) }] }),
      voidOne: async () => {
        const kind = pick(['sales', 'purchases', 'payments', 'exchanges'] as const) ?? 'sales';
        const id = pick(made[kind]);
        return id ? send(admin, `/api/${kind}/${id}/void`, { reason: 'Entered twice' }) : undefined;
      },
    };
    const names = ['sale', 'sale', 'sale', 'purchase', 'purchase', 'receipt', 'paySupplier', 'damage', 'settleDamage', 'exchange', 'exchange', 'adjust', 'voidOne', 'voidOne'];

    const check = async (at: number): Promise<void> => {
      expect(await findDrift(), `drift after step ${at}`).toEqual([]);
      const customer = await Customer.findById(customerId, { balance: 1 }).lean();
      const supplier = await Supplier.findById(supplierId, { balance: 1 }).lean();
      expect(await ledger.balanceFromLedger('CUSTOMER', customerId), `customer after step ${at}`).toBe(customer?.balance);
      expect(await ledger.balanceFromLedger('SUPPLIER', supplierId), `supplier after step ${at}`).toBe(supplier?.balance);
      expect(await Product.countDocuments({ $or: [{ stockQty: { $lt: 0 } }, { damagedQty: { $lt: 0 } }] }), `below zero after step ${at}`).toBe(0);
    };

    for (let i = 1; i <= 160; i++) {
      const name = pick(names) ?? 'sale';
      const res = await steps[name]?.();
      if (res) {
        // Refusals are part of the run (no stock, voided already, on an exchange); a crash or a bad request is not.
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
    const { ids, supplierId, customerId, purchaseId } = await shop(admin, [{ code: 'LMP', cost: '60', price: '100', qty: '50' }]);
    const sale = await post(admin, '/api/sales', { date: TODAY, customerId, items: [{ productId: ids[0], qty: '5', unitPrice: '100' }], vatRate: '0', payments: [] });
    const receipt = await post(admin, '/api/payments', { direction: 'IN', customerId, date: TODAY, method: 'CASH', amount: '500', allocations: [{ docType: 'SALE', docId: idOf(sale), amount: '500' }] });
    const voucher = await post(admin, '/api/payments', { direction: 'OUT', supplierId, date: TODAY, method: 'CASH', amount: '100', allocations: [] });
    const line = (await admin.get('/api/exchanges/returnable').query({ q: sale.body.data.saleNo })).body.data[0].lines[0].saleItemId;
    const exchange = await post(admin, '/api/exchanges', {
      saleId: idOf(sale),
      date: TODAY,
      returnLines: [{ saleItemId: line, qty: '1', condition: 'FAULTY', damageType: 'DEFECTIVE' }],
      settlement: 'REFUND_REQUESTED',
    });
    const damage = await post(admin, '/api/damages', { date: TODAY, productId: ids[0], qty: '2', type: 'BROKEN', reason: 'Dropped' });
    const ret = await post(admin, '/api/supplier-returns', { supplierId, date: TODAY, lines: [{ damageId: idOf(damage), qty: '2', resolution: 'REPLACE' }] });

    const upload = await admin.post('/api/settings/company/logo').set(CSRF).attach('file', png(96, 48), 'logo.png');
    expect(upload.status, JSON.stringify(upload.body.error ?? null)).toBe(200);

    const range = `from=${TODAY}&to=${TODAY}`;
    const files: Record<string, string[]> = {
      'GET /sales/:id/pdf': [`/sales/${idOf(sale)}/pdf`],
      'GET /payments/:id/pdf': [`/payments/${idOf(receipt)}/pdf`, `/payments/${idOf(voucher)}/pdf`],
      'GET /exchanges/:id/pdf': [`/exchanges/${idOf(exchange)}/pdf`],
      'GET /supplier-returns/:id/pdf': [`/supplier-returns/${idOf(ret)}/pdf`],
      'GET /purchases/:id/pdf': [`/purchases/${purchaseId}/pdf`],
      'GET /damages/report.pdf': [`/damages/report.pdf?${range}`],
      'GET /customers/:id/ledger.pdf': [`/customers/${customerId}/ledger.pdf`],
    };
    // A new PDF route has to be added here.
    const served = collectRoutes(testApp()).filter((r) => r.path.endsWith('pdf')).map((r) => `${r.method} ${r.path}`);
    expect(served.sort()).toEqual(Object.keys(files).sort());

    const reports = [...INV_REPORTS.map((name) => `/reports/${name}/export?format=pdf&${range}`), `/reports/daily/export?format=pdf&date=${TODAY}`];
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
