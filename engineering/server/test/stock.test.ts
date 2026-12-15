import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { withTx } from '../src/lib/db';
import type { DocRef } from '../src/lib/doc-ref';
import { Category } from '../src/modules/categories/category.model';
import { Notification } from '../src/modules/notifications/notification.model';
import { Product } from '../src/modules/products/product.model';
import * as stock from '../src/modules/stock/stock.service';
import { StockMovement } from '../src/modules/stock/stock-movement.model';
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
  });
  return p._id;
}
const counters = async (id: mongoose.Types.ObjectId) => Product.findById(id, { stockQty: 1, avgCost: 1, _id: 0 }).lean();

describe('StockService (trd.md §5.2–5.3, schema.md §12)', () => {
  it('stock in moves the weighted average cost; stock out uses it and records the balance', async () => {
    const id = await product();
    await withTx((s) => stock.stockIn([{ product: id, qty: units(10), unitCost: taka(100) }], { type: 'RECEIPT_IN', ref: ref('STOCK_RECEIPT', 'RCV-1'), date: DAY }, s));
    await withTx((s) => stock.stockIn([{ product: id, qty: units(10), unitCost: taka(130) }], { type: 'RECEIPT_IN', ref: ref('STOCK_RECEIPT', 'RCV-2'), date: DAY }, s));
    expect(await counters(id)).toEqual({ stockQty: units(20), avgCost: taka(115) });

    const [out] = await withTx((s) => stock.stockOut([{ product: id, qty: units(5) }], { type: 'CHALLAN_OUT', ref: ref('CHALLAN', 'CHL-1'), date: DAY }, s));
    expect(out).toMatchObject({ qty: -units(5), unitCost: taka(115), balanceAfter: units(15) });
    expect((await counters(id))?.avgCost).toBe(taka(115)); // OUT never changes the average
  });

  it('INSUFFICIENT_STOCK aborts the whole transaction, other lines included', async () => {
    const a = await product('A-1');
    const b = await product('B-1');
    await withTx((s) => stock.stockIn([{ product: a, qty: units(5), unitCost: taka(10) }, { product: b, qty: units(1), unitCost: taka(10) }], { type: 'OPENING', ref: ref('OPENING', 'OPENING'), date: DAY }, s));
    const attempt = withTx((s) =>
      stock.stockOut([{ product: a, qty: units(2) }, { product: b, qty: units(3) }], { type: 'CHALLAN_OUT', ref: ref('CHALLAN', 'CHL-2'), date: DAY }, s),
    );
    await expect(attempt).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK', details: [{ available: '1.000', requested: '3.000' }] });
    expect((await counters(a))?.stockQty).toBe(units(5));
    expect(await StockMovement.countDocuments({ type: 'CHALLAN_OUT' })).toBe(0);
  });

  it('two parallel stock-outs of the last unit: exactly one succeeds', async () => {
    const id = await product();
    await withTx((s) => stock.stockIn([{ product: id, qty: units(1), unitCost: taka(50) }], { type: 'OPENING', ref: ref('OPENING', 'OPENING'), date: DAY }, s));
    const challan = (no: string) =>
      withTx((s) => stock.stockOut([{ product: id, qty: units(1) }], { type: 'CHALLAN_OUT', ref: ref('CHALLAN', no), date: DAY }, s));
    const results = await Promise.allSettled([challan('CHL-A'), challan('CHL-B')]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await counters(id))?.stockQty).toBe(0);
    expect(await StockMovement.countDocuments({ type: 'CHALLAN_OUT' })).toBe(1);
  });

  it('reverse writes VOID_REVERSAL movements, only once, and not after the stock has gone out', async () => {
    const id = await product();
    const purchase = ref('STOCK_RECEIPT', 'RCV-9');
    await withTx((s) => stock.stockIn([{ product: id, qty: units(3), unitCost: taka(10) }], { type: 'RECEIPT_IN', ref: purchase, date: DAY }, s));
    const sale = ref('CHALLAN', 'CHL-9');
    await withTx((s) => stock.stockOut([{ product: id, qty: units(2) }], { type: 'CHALLAN_OUT', ref: sale, date: DAY }, s));

    await expect(withTx((s) => stock.reverse(purchase, { date: DAY, note: 'wrong supplier' }, s))).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    const undone = await withTx((s) => stock.reverse(sale, { date: DAY, note: 'typed twice' }, s));
    expect(undone).toMatchObject([{ type: 'VOID_REVERSAL', qty: units(2), unitCost: taka(10), ref: { no: 'CHL-9' } }]);
    expect((await counters(id))?.stockQty).toBe(units(3));
    await expect(withTx((s) => stock.reverse(sale, { date: DAY }, s))).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  });

  it('FR-B8-04 history lists every movement newest first; the integrity job finds drift and tells Admin', async () => {
    const id = await product();
    for (const no of ['RCV-1', 'RCV-2']) {
      await withTx((s) => stock.stockIn([{ product: id, qty: units(1), unitCost: taka(5) }], { type: 'RECEIPT_IN', ref: ref('STOCK_RECEIPT', no), date: DAY }, s));
    }
    const page = await stock.history(String(id), { page: 1, limit: 25 });
    expect(page.total).toBe(2);
    expect(page.rows.map((r) => [r.ref.no, r.qty, r.balanceAfter])).toEqual([
      ['RCV-2', '+1.000', '2.000'],
      ['RCV-1', '+1.000', '1.000'],
    ]);
    expect(await stockIntegrity()).toEqual([]);

    await createUser('ADMIN');
    await Product.updateOne({ _id: id }, { $inc: { stockQty: 500 } }); // a write that skipped StockService
    const drift = await stockIntegrity();
    expect(drift).toEqual([{ productId: String(id), code: 'P-1', counter: 2500, movements: 2000 }]);
    expect(await Notification.findOne({ kind: 'STOCK_DRIFT' }).lean()).toMatchObject({ title: 'Stock check found 1 mismatch' });
  });
});
