import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { Category } from '../src/modules/categories/category.model';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { Customer } from '../src/modules/customers/customer.model';
import { LedgerEntry } from '../src/modules/ledger/ledger-entry.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import * as opening from '../src/modules/opening/opening.service';
import { Product } from '../src/modules/products/product.model';
import { StockMovement } from '../src/modules/stock/stock-movement.model';
import * as stock from '../src/modules/stock/stock.service';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { Unit } from '../src/modules/units/unit.model';
import { withTx } from '../src/lib/db';
import { createUser, useTestDb } from './helpers';

useTestDb();

const taka = (n: number) => n * 100 * 100; // ৳n as Cost
const paisa = (n: number) => n * 100; // ৳n as Money
const units = (n: number) => n * 1000;

async function product(code: string, allowDecimals = false) {
  const category = await Category.create({ name: `Cat ${code}` });
  const unit = await Unit.create({ name: `Unit ${code}`, shortName: `u-${code}`, allowDecimals });
  const p = await Product.create({ code, name: `Product ${code}`, nameLower: `product ${code.toLowerCase()}`, category: category._id, unit: unit._id });
  return String(p._id);
}
async function admin() {
  const u = await createUser('ADMIN');
  return { id: u.id, role: u.role };
}
const counters = async (id: string) => Product.findById(id, { stockQty: 1, avgCost: 1, _id: 0 }).lean();

describe('Opening balance (FR-B8-02)', () => {
  it('FR-B8-02: draft lines are saved, replaced, removed, totalled and checked against the unit', async () => {
    const actor = await admin();
    const a = await product('A-1');
    const b = await product('B-1', true);
    await opening.putLines({ lines: [{ productId: a, qty: units(10), unitCost: taka(50) }, { productId: b, qty: 2500, unitCost: taka(40) }] }, actor);
    await opening.putLines({ lines: [{ productId: a, qty: units(4), unitCost: taka(50) }] }, actor);
    let v = await opening.view();
    expect(v).toMatchObject({ status: 'DRAFT', stockLines: 2, stockValue: '300.00' }); // 4×50 + 2.5×40
    const list = await opening.listLines({ page: 1, limit: 25, q: 'b-' });
    expect(list.total).toBe(1);
    expect(list.rows[0]).toMatchObject({ qty: '2.500', unitCost: '40.0000', value: '100.00', product: { code: 'B-1' } });

    await opening.putLines({ lines: [{ productId: b, qty: 0, unitCost: 0 }] }, actor);
    v = await opening.view();
    expect(v.stockLines).toBe(1);
    await expect(opening.putLines({ lines: [{ productId: a, qty: 1500, unitCost: taka(1) }] }, actor)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await StockMovement.countDocuments()).toBe(0); // nothing posts before lock
  });

  it('FR-B8-02: lock posts stock and dues once, then the draft can no longer be edited', async () => {
    const actor = await admin();
    await expect(opening.lock(actor)).rejects.toMatchObject({ code: 'BUSINESS_RULE' }); // zero lines
    const a = await product('A-2');
    await opening.putLines({ lines: [{ productId: a, qty: units(10), unitCost: taka(50) }] }, actor);
    const c = await Customer.create({ code: 'ECUS-000001', name: 'Akij', nameLower: 'akij', type: 'CORPORATE', openingDue: paisa(700) });
    const s = await Supplier.create({ code: 'ESUP-000001', name: 'Rafiq', nameLower: 'rafiq', isSubcontractor: true, openingPayable: paisa(1200) });
    await Customer.create({ code: 'ECUS-000002', name: 'No due', nameLower: 'no due', type: 'INDIVIDUAL' });
    expect(await opening.view()).toMatchObject({ customersWithDue: 1, customerDues: '700.00', suppliersWithPayable: 1, supplierPayables: '1200.00' });

    const v = await opening.lock(actor);
    expect(v).toMatchObject({ status: 'LOCKED', stockLines: 1, stockValue: '500.00' });
    expect((await Customer.findById(c._id).lean())?.balance).toBe(paisa(700));
    expect((await Supplier.findById(s._id).lean())?.balance).toBe(paisa(1200));
    expect(await LedgerEntry.countDocuments({ kind: 'OPENING' })).toBe(2);
    expect(v.lockedBy?.id).toBe(actor.id);
    expect(await counters(a)).toEqual({ stockQty: units(10), avgCost: taka(50) });
    expect(await StockMovement.countDocuments({ type: 'OPENING' })).toBe(1);

    await expect(opening.lock(actor)).rejects.toMatchObject({ code: 'OPENING_LOCKED' });
    await expect(opening.putLines({ lines: [{ productId: a, qty: units(1), unitCost: 0 }] }, actor)).rejects.toMatchObject({ code: 'OPENING_LOCKED' });
    await expect(opening.updateDate('2026-12-01', actor)).rejects.toMatchObject({ code: 'OPENING_LOCKED' });
    await expect(opening.assertOpeningDueEditable(true)).rejects.toMatchObject({ code: 'OPENING_LOCKED' });
    expect(await AuditLog.countDocuments({ entity: 'OpeningBalance', action: 'LOCK' })).toBe(1);
  });

  it('FR-B8-02: after lock a stock change re-values what is on hand and posts the quantity difference', async () => {
    const actor = await admin();
    const reason = 'Counted again';
    await expect(opening.change({ target: 'STOCK', productId: await product('X-0'), qty: units(1), unitCost: 0, reason }, actor)).rejects.toMatchObject({ code: 'BUSINESS_RULE' }); // still a draft
    const a = await product('A-3');
    await opening.putLines({ lines: [{ productId: a, qty: units(10), unitCost: taka(100) }] }, actor);
    await opening.lock(actor);
    // 4 went out on a challan, 6 left at ৳100
    await withTx((s) => stock.stockOut([{ product: a, qty: units(4) }], { type: 'CHALLAN_OUT', ref: { type: 'CHALLAN', id: new mongoose.Types.ObjectId(), no: 'CHL-1' }, date: '2026-12-10' }, s));

    // The cost was really ৳110: +10 × 10 spread over the 6 on hand → 116.6667
    await opening.change({ target: 'STOCK', productId: a, qty: units(10), unitCost: taka(110), reason }, actor);
    expect(await counters(a)).toEqual({ stockQty: units(6), avgCost: 1_166_667 });
    // And 2 more were on the shelf
    await opening.change({ target: 'STOCK', productId: a, qty: units(12), unitCost: taka(110), reason }, actor);
    const adj = await StockMovement.findOne({ type: 'OPENING_ADJ' }).lean();
    expect(adj).toMatchObject({ qty: units(2), unitCost: taka(110), note: reason });
    expect((await counters(a))?.stockQty).toBe(units(8));
    // Fewer than thought: −3 goes out
    await opening.change({ target: 'STOCK', productId: a, qty: units(9), unitCost: taka(110), reason }, actor);
    expect((await counters(a))?.stockQty).toBe(units(5));
    await expect(opening.change({ target: 'STOCK', productId: a, qty: units(9), unitCost: taka(110), reason }, actor)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
    // Can't take out more than is on hand
    await expect(opening.change({ target: 'STOCK', productId: a, qty: 0, unitCost: 0, reason }, actor)).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });

    const audits = await AuditLog.find({ entity: 'OpeningBalance', action: 'CORRECT' }).lean();
    expect(audits).toHaveLength(3);
    expect(audits.every((a) => a.reason === reason)).toBe(true);
    expect(await stock.findDrift()).toEqual([]);
  });

  it('FR-B8-02: after lock an opening due changes only through a change with a reason', async () => {
    const actor = await admin();
    const a = await product('A-4');
    await opening.putLines({ lines: [{ productId: a, qty: units(1), unitCost: taka(1) }] }, actor);
    const c = await Customer.create({ code: 'ECUS-000010', name: 'Due', nameLower: 'due', type: 'CORPORATE', openingDue: paisa(500) });
    const s = await Supplier.create({ code: 'ESUP-000010', name: 'Pay', nameLower: 'pay', openingPayable: paisa(300) });
    await opening.lock(actor);

    await opening.change({ target: 'CUSTOMER', customerId: String(c._id), amount: paisa(450), reason: 'Paid before go-live' }, actor);
    await opening.change({ target: 'SUPPLIER', supplierId: String(s._id), amount: paisa(800), reason: 'Missed a bill' }, actor);
    await expect(
      opening.change({ target: 'SUPPLIER', supplierId: String(s._id), amount: paisa(800), reason: 'Same again' }, actor),
    ).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
    expect(await Customer.findById(c._id).lean()).toMatchObject({ openingDue: paisa(450), balance: paisa(450) });
    expect(await Supplier.findById(s._id).lean()).toMatchObject({ openingPayable: paisa(800), balance: paisa(800) });
    expect(await LedgerEntry.findOne({ party: c._id, kind: 'OPENING_ADJ' }).lean()).toMatchObject({ debit: 0, credit: paisa(50) });
    expect(await LedgerEntry.findOne({ party: s._id, kind: 'OPENING_ADJ' }).lean()).toMatchObject({ debit: 0, credit: paisa(500) });
    expect(await AuditLog.countDocuments({ entity: 'OpeningBalance', action: 'CORRECT' })).toBe(2);
    // SC-3: cache = Σ ledger
    expect(await ledger.balanceFromLedger('CUSTOMER', c._id)).toBe(paisa(450));
    expect(await ledger.balanceFromLedger('SUPPLIER', s._id)).toBe(paisa(800));
  });
});
