import { describe, expect, it } from 'vitest';
import type { CreatePurchaseInput } from '@shared/schemas/purchases';
import { stockIntegrity } from '../src/jobs/stock-integrity';
import { Category } from '../src/modules/categories/category.model';
import { Customer } from '../src/modules/customers/customer.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import * as opening from '../src/modules/opening/opening.service';
import * as payments from '../src/modules/payments/payments.service';
import { Product } from '../src/modules/products/product.model';
import * as purchases from '../src/modules/purchases/purchases.service';
import * as adjustments from '../src/modules/stock-adjustments/stock-adjustments.service';
import { findDrift } from '../src/modules/stock/stock.service';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { Unit } from '../src/modules/units/unit.model';
import { createUser, loginAs, useTestDb } from './helpers';

/**
 * The M1 gate (plan.md, M1 row): after a mixed run of every M1 document, each stock counter still
 * equals the sum of its movements (schema.md §12 rule 1) and each cached party balance equals its
 * ledger (rule 10). The single-feature cases live in each feature's own tests.
 */
useTestDb();

const paisa = (n: number) => Math.round(n * 100); // ৳n as Money
const units = (n: number) => Math.round(n * 1000);

async function product(code: string, allowDecimals: boolean) {
  const category = await Category.create({ name: `Cat ${code}` });
  const unit = await Unit.create({ name: `Unit ${code}`, shortName: `u-${code}`, allowDecimals });
  const p = await Product.create({ code, name: `Product ${code}`, nameLower: `product ${code.toLowerCase()}`, category: category._id, unit: unit._id, buyPrice: 0, shopPrice: 0, wholesalePrice: 0 });
  return String(p._id);
}
type Actor = { id: string; role: Awaited<ReturnType<typeof createUser>>['role'] };

function buy(supplierId: string, productId: string, qty: number, unitCost: number, over: Partial<CreatePurchaseInput> = {}): CreatePurchaseInput {
  return {
    supplierId,
    date: '2026-12-03',
    supplierInvoiceNo: null,
    items: [{ productId, qty: units(qty), unitCost: paisa(unitCost), discount: 0 }],
    discount: 0,
    vatAmount: 0,
    otherCharges: 0,
    receiveNow: true,
    note: null,
    ...over,
  };
}
const stockOf = async (id: string) => (await Product.findById(id, { stockQty: 1 }).lean())?.stockQty;

describe('M1 gate', () => {
  it('SC-1 / FR-A3-05: after opening, purchases, receipts, a void, a payment and a count, stock and ledgers still agree', async () => {
    const u = await createUser('ADMIN');
    const actor: Actor = { id: u.id, role: u.role };
    const a = await product('GATE-A', false);
    const b = await product('GATE-B', true);
    const s = String((await Supplier.create({ code: 'SUP-000001', name: 'Gate supplier', nameLower: 'gate supplier', openingPayable: paisa(1200) }))._id);
    const c = String((await Customer.create({ code: 'CUS-000001', name: 'Gate customer', nameLower: 'gate customer', type: 'RETAIL', openingDue: paisa(700) }))._id);

    // Opening balance, then locked: the draft can't change any more.
    await opening.putLines({ lines: [{ productId: a, qty: units(10), unitCost: paisa(50) }, { productId: b, qty: units(2.5), unitCost: paisa(20) }] }, actor);
    await opening.lock(actor);
    await expect(opening.putLines({ lines: [{ productId: a, qty: units(1), unitCost: 0 }] }, actor)).rejects.toMatchObject({ code: 'OPENING_LOCKED' });

    // Bought and received now, part-paid; bought for later and received in two parts; bought and voided.
    const p1 = await purchases.create(buy(s, a, 5, 100, { payment: { amount: paisa(200), method: 'CASH', reference: null } }), actor);
    const p2 = await purchases.create(buy(s, b, 10, 30, { receiveNow: false }), actor);
    const itemB = p2.items[0]?.id ?? '';
    await purchases.receive(p2.id, { date: '2026-12-04', lines: [{ itemId: itemB, qty: units(4) }] }, actor);
    await purchases.receive(p2.id, { date: '2026-12-05', lines: [{ itemId: itemB, qty: units(2.5) }] }, actor);
    const p3 = await purchases.create(buy(s, a, 3, 10), actor);
    await purchases.voidPurchase(p3.id, { reason: 'Entered twice' }, actor);

    // A later payment: the rest of P1, part of the opening payable, and 100 left as an advance.
    await payments.create(
      {
        direction: 'OUT',
        supplierId: s,
        date: '2026-12-10',
        method: 'CASH',
        amount: paisa(800),
        reference: null,
        note: null,
        allocations: [
          { docType: 'PURCHASE', docId: p1.id, amount: paisa(300) },
          { docType: 'OPENING', docId: s, amount: paisa(400) },
        ],
      },
      actor,
    );

    // A shelf count: one A missing, B right.
    await adjustments.create({ date: '2026-12-12', reason: 'Gate count', lines: [{ productId: a, countedQty: units(14) }, { productId: b, countedQty: units(6.5) }] }, actor);

    expect(await stockOf(a)).toBe(units(10 + 5 + 3 - 3 - 1));
    expect(await stockOf(b)).toBe(units(2.5 + 4 + 2.5 - 2.5));
    expect(await findDrift()).toEqual([]);
    expect(await stockIntegrity()).toEqual([]);

    expect(await purchases.get(p1.id)).toMatchObject({ paidAmount: '500.00', due: '0.00', paymentStatus: 'PAID', receiveStatus: 'RECEIVED' });
    expect(await purchases.get(p2.id)).toMatchObject({ due: '300.00', receiveStatus: 'PARTIAL' });
    // We owe: opening 1200 + P1 500 + P2 300 − paid 200 − paid 800 = 1000 (P3 came and went).
    const supplierBalance = (await Supplier.findById(s, { balance: 1 }).lean())?.balance;
    expect(supplierBalance).toBe(paisa(1000));
    expect(await ledger.balanceFromLedger('SUPPLIER', s)).toBe(supplierBalance);
    const customerBalance = (await Customer.findById(c, { balance: 1 }).lean())?.balance;
    expect(customerBalance).toBe(paisa(700));
    expect(await ledger.balanceFromLedger('CUSTOMER', c)).toBe(customerBalance);
  });
});

describe('NFR-2 list endpoints', () => {
  it(
    'answer 50-row pages with p95 under 400 ms over 4,000 products and 60 purchases',
    { timeout: 120_000 },
    async () => {
      const { agent, user } = await loginAs('ADMIN');
      const actor: Actor = { id: user.id, role: user.role };
      const category = await Category.create({ name: 'Cable' });
      const unit = await Unit.create({ name: 'Piece', shortName: 'pcs', allowDecimals: false });
      await Product.insertMany(
        Array.from({ length: 4000 }, (_, i) => ({
          code: `P-${String(i).padStart(4, '0')}`,
          name: `Product number ${i}`,
          nameLower: `product number ${i}`,
          category: category._id,
          unit: unit._id,
          buyPrice: 1000,
          shopPrice: 1250,
          wholesalePrice: 1100,
          minStock: units(5),
        })),
      );
      const productId = String((await Product.findOne({ code: 'P-0001' }, { _id: 1 }).lean())?._id);
      const supplierId = String((await Supplier.create({ code: 'SUP-000001', name: 'Busy supplier', nameLower: 'busy supplier' }))._id);
      await Customer.create({ code: 'CUS-000001', name: 'A customer', nameLower: 'a customer', type: 'RETAIL' });
      for (let i = 0; i < 60; i++) {
        await purchases.create(buy(supplierId, productId, 1, 10, { receiveNow: i % 2 === 0 }), actor);
      }

      const paths = [
        '/api/products?limit=50',
        '/api/products?q=number&limit=50',
        '/api/products?lowStock=true&limit=50',
        `/api/products/${productId}/movements?limit=50`,
        '/api/customers?limit=50',
        '/api/suppliers?limit=50',
        `/api/suppliers/${supplierId}/ledger?limit=50`,
        '/api/purchases?limit=50',
        '/api/purchases/pending?limit=50',
        '/api/payments?limit=50',
        '/api/stock-adjustments?limit=50',
        '/api/audit-logs?limit=50',
        '/api/users?limit=50',
      ];
      const RUNS = 20;
      for (const path of paths) {
        const times: number[] = [];
        for (let i = 0; i < RUNS; i++) {
          const t0 = performance.now();
          const res = await agent.get(path);
          times.push(performance.now() - t0);
          expect(res.status, path).toBe(200);
        }
        times.sort((x, y) => x - y);
        const p95 = times[Math.ceil(RUNS * 0.95) - 1] ?? Infinity;
        expect(p95, `${path} p95 ${p95.toFixed(0)} ms`).toBeLessThan(400);
      }
    },
  );
});
