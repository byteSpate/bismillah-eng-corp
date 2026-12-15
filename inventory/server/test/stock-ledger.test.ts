import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { withTx } from '../src/lib/db';
import type { DocRef } from '../src/lib/doc-ref';
import { Category } from '../src/modules/categories/category.model';
import { Customer } from '../src/modules/customers/customer.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import { LedgerEntry } from '../src/modules/ledger/ledger-entry.model';
import { Notification } from '../src/modules/notifications/notification.model';
import { Product } from '../src/modules/products/product.model';
import * as stock from '../src/modules/stock/stock.service';
import { StockMovement } from '../src/modules/stock/stock-movement.model';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { Unit } from '../src/modules/units/unit.model';
import { stockIntegrity } from '../src/jobs/stock-integrity';
import { createUser, useTestDb } from './helpers';

useTestDb();

const DAY = '2026-12-10';
const ref = (type: string, no: string): DocRef => ({ type, id: new mongoose.Types.ObjectId(), no });
const COST = 100; // Cost units per paisa
const taka = (n: number) => n * 100 * COST; // ৳n as Cost
const units = (n: number) => n * 1000; // n whole units as milli

async function product(code = 'P-1') {
  const category = await Category.create({ name: `Cat ${code}` });
  const unit = await Unit.create({ name: `Piece ${code}`, shortName: `pc-${code}` });
  const p = await Product.create({
    code,
    name: `Product ${code}`,
    nameLower: `product ${code.toLowerCase()}`,
    category: category._id,
    unit: unit._id,
    buyPrice: 0,
    shopPrice: 0,
    wholesalePrice: 0,
  });
  return p._id;
}
const counters = async (id: mongoose.Types.ObjectId) => Product.findById(id, { stockQty: 1, damagedQty: 1, avgCost: 1, _id: 0 }).lean();

describe('StockService (trd.md §5.2–5.3, schema.md §12)', () => {
  it('stock in moves the weighted average cost; stock out uses it and records the balance', async () => {
    const id = await product();
    await withTx((s) => stock.stockIn([{ product: id, qty: units(10), unitCost: taka(100) }], { type: 'PURCHASE_IN', ref: ref('PURCHASE', 'PUR-1'), date: DAY }, s));
    await withTx((s) => stock.stockIn([{ product: id, qty: units(10), unitCost: taka(130) }], { type: 'PURCHASE_IN', ref: ref('PURCHASE', 'PUR-2'), date: DAY }, s));
    expect(await counters(id)).toEqual({ stockQty: units(20), damagedQty: 0, avgCost: taka(115) });

    const [out] = await withTx((s) => stock.stockOut([{ product: id, qty: units(5) }], { type: 'SALE_OUT', ref: ref('SALE', 'SAL-1'), date: DAY }, s));
    expect(out).toMatchObject({ qty: -units(5), unitCost: taka(115), balanceAfter: units(15) });
    expect((await counters(id))?.avgCost).toBe(taka(115)); // OUT never changes the average
  });

  it('INSUFFICIENT_STOCK aborts the whole transaction, other lines included', async () => {
    const a = await product('A-1');
    const b = await product('B-1');
    await withTx((s) => stock.stockIn([{ product: a, qty: units(5), unitCost: taka(10) }, { product: b, qty: units(1), unitCost: taka(10) }], { type: 'OPENING', ref: ref('OPENING', 'OPENING'), date: DAY }, s));
    const attempt = withTx((s) =>
      stock.stockOut([{ product: a, qty: units(2) }, { product: b, qty: units(3) }], { type: 'SALE_OUT', ref: ref('SALE', 'SAL-2'), date: DAY }, s),
    );
    await expect(attempt).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK', details: [{ available: '1.000', requested: '3.000' }] });
    expect((await counters(a))?.stockQty).toBe(units(5));
    expect(await StockMovement.countDocuments({ type: 'SALE_OUT' })).toBe(0);
  });

  it('two parallel stock-outs of the last unit: exactly one succeeds', async () => {
    const id = await product();
    await withTx((s) => stock.stockIn([{ product: id, qty: units(1), unitCost: taka(50) }], { type: 'OPENING', ref: ref('OPENING', 'OPENING'), date: DAY }, s));
    const sell = (no: string) =>
      withTx((s) => stock.stockOut([{ product: id, qty: units(1) }], { type: 'SALE_OUT', ref: ref('SALE', no), date: DAY }, s));
    const results = await Promise.allSettled([sell('SAL-A'), sell('SAL-B')]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await counters(id))?.stockQty).toBe(0);
    expect(await StockMovement.countDocuments({ type: 'SALE_OUT' })).toBe(1);
  });

  it('damaged stock has its own counter and leaves the average alone', async () => {
    const id = await product();
    await withTx(async (s) => {
      await stock.stockIn([{ product: id, qty: units(4), unitCost: taka(20) }], { type: 'OPENING', ref: ref('OPENING', 'OPENING'), date: DAY }, s);
      const damage = ref('DAMAGE', 'DMG-1');
      await stock.stockOut([{ product: id, qty: units(1) }], { type: 'DAMAGE_OUT', ref: damage, date: DAY }, s);
      await stock.stockIn([{ product: id, qty: units(1), unitCost: taka(99), bucket: 'DAMAGED' }], { type: 'DAMAGE_OUT', ref: damage, date: DAY }, s);
    });
    expect(await counters(id)).toEqual({ stockQty: units(3), damagedQty: units(1), avgCost: taka(20) });
  });

  it('reverse writes VOID_REVERSAL movements, only once, and not after the stock has gone out', async () => {
    const id = await product();
    const purchase = ref('PURCHASE', 'PUR-9');
    await withTx((s) => stock.stockIn([{ product: id, qty: units(3), unitCost: taka(10) }], { type: 'PURCHASE_IN', ref: purchase, date: DAY }, s));
    const sale = ref('SALE', 'SAL-9');
    await withTx((s) => stock.stockOut([{ product: id, qty: units(2) }], { type: 'SALE_OUT', ref: sale, date: DAY }, s));

    await expect(withTx((s) => stock.reverse(purchase, { date: DAY, note: 'wrong supplier' }, s))).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    const undone = await withTx((s) => stock.reverse(sale, { date: DAY, note: 'typed twice' }, s));
    expect(undone).toMatchObject([{ type: 'VOID_REVERSAL', qty: units(2), unitCost: taka(10), ref: { no: 'SAL-9' } }]);
    expect((await counters(id))?.stockQty).toBe(units(3));
    await expect(withTx((s) => stock.reverse(sale, { date: DAY }, s))).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  });

  it('SC-1 history lists every movement newest first; the integrity job finds drift and tells Admin', async () => {
    const id = await product();
    for (const no of ['PUR-1', 'PUR-2']) {
      await withTx((s) => stock.stockIn([{ product: id, qty: units(1), unitCost: taka(5) }], { type: 'PURCHASE_IN', ref: ref('PURCHASE', no), date: DAY }, s));
    }
    const page = await stock.history(String(id), { page: 1, limit: 25 });
    expect(page.total).toBe(2);
    expect(page.rows.map((r) => [r.ref.no, r.qty, r.balanceAfter])).toEqual([
      ['PUR-2', '+1.000', '2.000'],
      ['PUR-1', '+1.000', '1.000'],
    ]);
    expect(await stockIntegrity()).toEqual([]);

    await createUser('ADMIN');
    await Product.updateOne({ _id: id }, { $inc: { stockQty: 500 } }); // a write that skipped StockService
    const drift = await stockIntegrity();
    expect(drift).toEqual([{ productId: String(id), code: 'P-1', bucket: 'SALEABLE', counter: 2500, movements: 2000 }]);
    expect(await Notification.findOne({ kind: 'STOCK_DRIFT' }).lean()).toMatchObject({ title: 'Stock check found 1 mismatch' });
  });
});

describe('LedgerService (schema.md §3, §12 rule 10)', () => {
  const customer = async () => (await Customer.create({ code: 'CUS-000001', name: 'Rahim', nameLower: 'rahim', type: 'RETAIL' }))._id;
  const supplier = async () => (await Supplier.create({ code: 'SUP-000001', name: 'BRB', nameLower: 'brb' }))._id;

  it('SC-3 posting keeps the cached balance equal to Σ ledger, in each party’s own sign', async () => {
    const c = await customer();
    const sup = await supplier();
    await withTx((s) =>
      ledger.post(
        [
          { partyType: 'CUSTOMER', party: c, kind: 'SALE', debit: 150_000, date: '2026-12-01', ref: ref('SALE', 'SAL-1') },
          { partyType: 'CUSTOMER', party: c, kind: 'PAYMENT_IN', credit: 50_000, date: '2026-12-02', ref: ref('PAYMENT', 'PAY-1') },
          { partyType: 'SUPPLIER', party: sup, kind: 'PURCHASE', credit: 300_000, date: '2026-12-01', ref: ref('PURCHASE', 'PUR-1') },
          { partyType: 'SUPPLIER', party: sup, kind: 'PAYMENT_OUT', debit: 100_000, date: '2026-12-03', ref: ref('PAYMENT', 'PAY-2') },
        ],
        s,
      ),
    );
    expect((await Customer.findById(c).lean())?.balance).toBe(100_000);
    expect(await ledger.balanceFromLedger('CUSTOMER', c)).toBe(100_000);
    expect((await Supplier.findById(sup).lean())?.balance).toBe(200_000);
    expect(await ledger.balanceFromLedger('SUPPLIER', sup)).toBe(200_000);
  });

  it('rejects an entry with both or neither side, and a party that does not exist', async () => {
    const c = await customer();
    const bad = (debit: number, credit: number) =>
      withTx((s) => ledger.post([{ partyType: 'CUSTOMER', party: c, kind: 'SALE', debit, credit, date: DAY, ref: ref('SALE', 'X') }], s));
    await expect(bad(0, 0)).rejects.toThrow(RangeError);
    await expect(bad(5, 5)).rejects.toThrow(RangeError);
    const ghost = withTx((s) =>
      ledger.post([{ partyType: 'SUPPLIER', party: new mongoose.Types.ObjectId(), kind: 'PURCHASE', credit: 1, date: DAY, ref: ref('PURCHASE', 'X') }], s),
    );
    await expect(ghost).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await LedgerEntry.countDocuments()).toBe(0);
  });

  it('reverse swaps debit and credit once; the statement brings the balance forward and runs it', async () => {
    const c = await customer();
    const sale = ref('SALE', 'SAL-7');
    await withTx((s) =>
      ledger.post(
        [
          { partyType: 'CUSTOMER', party: c, kind: 'OPENING', debit: 10_000, date: '2026-11-30', ref: ref('OPENING', 'OPENING') },
          { partyType: 'CUSTOMER', party: c, kind: 'SALE', debit: 25_000, date: '2026-12-05', ref: sale },
        ],
        s,
      ),
    );
    await withTx((s) => ledger.reverse(sale, { date: '2026-12-06', note: 'wrong customer' }, s));
    await expect(withTx((s) => ledger.reverse(sale, { date: '2026-12-06' }, s))).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
    expect((await Customer.findById(c).lean())?.balance).toBe(10_000);

    const view = await ledger.statement('CUSTOMER', String(c), { from: '2026-12-01' });
    expect(view).toMatchObject({
      openingBalance: '100.00',
      totalDebit: '250.00',
      totalCredit: '250.00',
      closingBalance: '100.00',
      party: { code: 'CUS-000001', type: 'CUSTOMER' },
    });
    expect(view.lines.map((l) => [l.kind, l.balance])).toEqual([
      ['SALE', '350.00'],
      ['VOID_REVERSAL', '100.00'],
    ]);
  });
});
