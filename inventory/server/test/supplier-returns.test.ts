import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import { withTx } from '../src/lib/db';
import { Category } from '../src/modules/categories/category.model';
import * as damages from '../src/modules/damages/damages.service';
import { LedgerEntry } from '../src/modules/ledger/ledger-entry.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import { Product } from '../src/modules/products/product.model';
import { StockMovement } from '../src/modules/stock/stock-movement.model';
import * as stock from '../src/modules/stock/stock.service';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import * as returns from '../src/modules/supplier-returns/supplier-returns.service';
import { Unit } from '../src/modules/units/unit.model';
import { createUser, useTestDb } from './helpers';

useTestDb();

const TODAY = todayBizDate();

/** A lamp (pc) with 10 in stock at ৳60, and a supplier we owe nothing. */
async function setup() {
  const category = await Category.create({ name: 'Lighting' });
  const unit = await Unit.create({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const p = await Product.create({ code: 'LAMP', name: 'Lamp', nameLower: 'lamp', category: category._id, unit: unit._id, buyPrice: 0, shopPrice: 10_000, wholesalePrice: 9_000 });
  await withTx((session) => stock.stockIn([{ product: p._id, qty: 10_000, unitCost: 600_000 }], { type: 'OPENING', ref: { type: 'OPENING', id: p._id, no: 'OPENING' }, date: '2026-12-01' }, session));
  const s = await Supplier.create({ code: 'SUP-000001', name: 'Lamp Traders', nameLower: 'lamp traders' });
  const u = await createUser('MANAGER');
  const admin = await createUser('ADMIN');
  return { lamp: String(p._id), supplier: String(s._id), manager: { id: u.id, role: u.role }, admin: { id: admin.id, role: admin.role } };
}
const counters = async (id: string) => {
  const p = await Product.findById(id, { stockQty: 1, damagedQty: 1 }).lean();
  return [p?.stockQty, p?.damagedQty];
};
const report = (productId: string, qty: number, actor: { id: string; role: 'ADMIN' | 'MANAGER' | 'SHOWROOM_STAFF' }) =>
  damages.report({ date: TODAY, productId, qty, type: 'DEFECTIVE', reason: 'Does not light' }, actor);

describe('Supplier returns (FR-A6-02)', () => {
  it('FR-A6-02 a return takes held damage out at its cost; credit lowers the payable at once; over-returns are refused', async () => {
    const { lamp, supplier, manager } = await setup();
    const a = await report(lamp, 4_000, manager);
    const b = await report(lamp, 2_000, manager);

    await expect(
      returns.create({ supplierId: supplier, date: TODAY, lines: [{ damageId: a.id, qty: 5_000, resolution: 'CREDIT' }], note: null }, manager),
    ).rejects.toMatchObject({ code: 'OVER_RETURN', details: [{ path: 'lines.0.qty' }] });
    await expect(
      returns.create({ supplierId: supplier, date: TODAY, lines: [{ damageId: a.id, qty: 1_500, resolution: 'CREDIT' }], note: null }, manager),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'lines.0.qty' }] });

    const r = await returns.create(
      {
        supplierId: supplier,
        date: TODAY,
        lines: [
          { damageId: a.id, qty: 3_000, resolution: 'REPLACE' },
          { damageId: b.id, qty: 2_000, resolution: 'CREDIT' },
        ],
        note: 'Batch 12 faulty',
      },
      manager,
    );
    expect(r.returnNo).toMatch(/^SRN-\d{4}-\d{6}$/);
    expect(r).toMatchObject({ value: '300.00', creditAmount: '120.00', openLines: 1, state: 'SENT', status: 'ACTIVE' });
    expect(r.lines.map((l) => [l.damage.damageNo, l.resolution, l.openQty, l.creditAmount])).toEqual([
      [a.damageNo, 'REPLACE', '3.000', '0.00'],
      [b.damageNo, 'CREDIT', '0.000', '120.00'],
    ]);
    expect(await counters(lamp)).toEqual([4_000, 1_000]);
    expect(await damages.get(a.id)).toMatchObject({ state: 'HELD', returnedQty: '3.000', heldQty: '1.000' });
    expect(await damages.get(b.id)).toMatchObject({ state: 'RETURNED_TO_SUPPLIER', heldQty: '0.000' });
    expect((await Supplier.findById(supplier, { balance: 1 }).lean())?.balance).toBe(-12_000);
    expect(await ledger.balanceFromLedger('SUPPLIER', supplier)).toBe(-12_000);
    expect((await LedgerEntry.find({ 'ref.type': 'SUPPLIER_RETURN' }).lean()).map((e) => [e.kind, e.debit])).toEqual([['SUPPLIER_CREDIT', 12_000]]);

    // Held damage that has gone back can't be returned again, written off or restored past what is held.
    await expect(
      returns.create({ supplierId: supplier, date: TODAY, lines: [{ damageId: b.id, qty: 1_000, resolution: 'CREDIT' }], note: null }, manager),
    ).rejects.toMatchObject({ details: [{ path: 'lines.0.damageId' }] });
    expect(await stock.findDrift()).toEqual([]);
  });

  it('FR-A6-02 replacements come into saleable stock; the rest can switch to credit; the return then settles', async () => {
    const { lamp, supplier, manager } = await setup();
    const a = await report(lamp, 3_000, manager);
    const r = await returns.create({ supplierId: supplier, date: TODAY, lines: [{ damageId: a.id, qty: 3_000, resolution: 'REPLACE' }], note: null }, manager);

    await expect(returns.receiveReplacements(r.id, { date: TODAY, lines: [{ damageId: a.id, qty: 4_000 }], note: null }, manager)).rejects.toMatchObject({
      code: 'OVER_RETURN',
      details: [{ path: 'lines.0.qty' }],
    });
    const part = await returns.receiveReplacements(r.id, { date: TODAY, lines: [{ damageId: a.id, qty: 1_000 }], note: 'First box' }, manager);
    expect(part).toMatchObject({ state: 'PARTLY_SETTLED', openLines: 1 });
    expect(part.lines[0]).toMatchObject({ replacedQty: '1.000', openQty: '2.000' });
    expect(await counters(lamp)).toEqual([8_000, 0]);
    expect((await Product.findById(lamp, { avgCost: 1 }).lean())?.avgCost).toBe(600_000);

    const done = await returns.switchToCredit(r.id, { date: TODAY, lines: [{ damageId: a.id, qty: 2_000 }], note: 'No more stock at supplier' }, manager);
    expect(done).toMatchObject({ state: 'SETTLED', openLines: 0, creditAmount: '120.00' });
    expect(done.lines[0]).toMatchObject({ replacedQty: '1.000', creditedQty: '2.000', openQty: '0.000', creditAmount: '120.00' });
    expect(done.settlements.map((s) => [s.kind, s.lines[0]?.qty, s.lines[0]?.amount])).toEqual([
      ['REPLACEMENT', '1.000', '0.00'],
      ['CREDIT', '2.000', '120.00'],
    ]);
    expect(await ledger.balanceFromLedger('SUPPLIER', supplier)).toBe(-12_000);
    await expect(returns.receiveReplacements(r.id, { date: TODAY, lines: [{ damageId: a.id, qty: 1_000 }], note: null }, manager)).rejects.toMatchObject({ code: 'OVER_RETURN' });
    const moves = (await StockMovement.find({ 'ref.type': 'SUPPLIER_RETURN' }).lean()).map((m) => `${m.type}:${m.bucket}:${String(m.qty)}`);
    expect(moves.sort()).toEqual(['REPLACEMENT_IN:SALEABLE:1000', 'SUPPLIER_RETURN:DAMAGED:-3000']);
    expect(await stock.findDrift()).toEqual([]);
  });

  it('FR-A6-02 Admin voids a return before any replacement: goods back to held damage, credit reversed; refused after', async () => {
    const { lamp, supplier, manager, admin } = await setup();
    const a = await report(lamp, 2_000, manager);
    const b = await report(lamp, 2_000, manager);
    const credit = await returns.create({ supplierId: supplier, date: TODAY, lines: [{ damageId: a.id, qty: 2_000, resolution: 'CREDIT' }], note: null }, manager);
    const replace = await returns.create({ supplierId: supplier, date: TODAY, lines: [{ damageId: b.id, qty: 2_000, resolution: 'REPLACE' }], note: null }, manager);
    expect(await counters(lamp)).toEqual([6_000, 0]);

    const voided = await returns.voidReturn(credit.id, { reason: 'Supplier refused the goods' }, admin);
    expect(voided).toMatchObject({ status: 'VOIDED', void: { reason: 'Supplier refused the goods' } });
    expect(await damages.get(a.id)).toMatchObject({ state: 'HELD', heldQty: '2.000', returnedQty: '0.000' });
    expect(await counters(lamp)).toEqual([6_000, 2_000]);
    expect(await ledger.balanceFromLedger('SUPPLIER', supplier)).toBe(0);
    await expect(returns.voidReturn(credit.id, { reason: 'Again' }, admin)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
    await expect(returns.switchToCredit(credit.id, { date: TODAY, lines: [{ damageId: a.id, qty: 1_000 }], note: null }, manager)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });

    await returns.receiveReplacements(replace.id, { date: TODAY, lines: [{ damageId: b.id, qty: 1_000 }], note: null }, manager);
    await expect(returns.voidReturn(replace.id, { reason: 'Mistake' }, admin)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });

    // The damage that came back can go out again, or be decided by Admin.
    await damages.writeOff(a.id, { reason: 'Supplier would not take it' }, admin);
    expect(await counters(lamp)).toEqual([7_000, 0]);
    expect((await returns.list({ page: 1, limit: 25, status: 'ACTIVE' })).rows.map((x) => x.id)).toEqual([replace.id]);
    expect(await stock.findDrift()).toEqual([]);
  });
});
