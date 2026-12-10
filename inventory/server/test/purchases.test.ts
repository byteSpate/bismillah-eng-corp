import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { CreatePurchaseInput } from '@shared/schemas/purchases';
import { withTx } from '../src/lib/db';
import { AuditLog } from '../src/modules/audit/audit-log.model';
import { Category } from '../src/modules/categories/category.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import { Payment } from '../src/modules/payments/payment.model';
import { Product } from '../src/modules/products/product.model';
import { GoodsReceipt } from '../src/modules/purchases/purchase.model';
import * as purchases from '../src/modules/purchases/purchases.service';
import { StockMovement } from '../src/modules/stock/stock-movement.model';
import * as stock from '../src/modules/stock/stock.service';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { Unit } from '../src/modules/units/unit.model';
import { createUser, useTestDb } from './helpers';

useTestDb();

const paisa = (n: number) => n * 100; // ৳n as Money
const units = (n: number) => n * 1000;

async function product(code: string, allowDecimals = false, isActive = true) {
  const category = await Category.create({ name: `Cat ${code}` });
  const unit = await Unit.create({ name: `Unit ${code}`, shortName: `u-${code}`, allowDecimals });
  const p = await Product.create({ code, name: `Product ${code}`, nameLower: `product ${code.toLowerCase()}`, category: category._id, unit: unit._id, buyPrice: 0, shopPrice: 0, wholesalePrice: 0, isActive });
  return String(p._id);
}
async function supplier(code = 'SUP-000001') {
  const s = await Supplier.create({ code, name: `Supplier ${code}`, nameLower: `supplier ${code.toLowerCase()}` });
  return String(s._id);
}
async function admin() {
  const u = await createUser('ADMIN');
  return { id: u.id, role: u.role };
}
const counters = async (id: string) => Product.findById(id, { stockQty: 1, avgCost: 1, _id: 0 }).lean();

function input(supplierId: string, a: string, b: string, over: Partial<CreatePurchaseInput> = {}): CreatePurchaseInput {
  return {
    supplierId,
    date: '2026-12-03',
    supplierInvoiceNo: 'SI-889',
    items: [
      { productId: a, qty: units(10), unitCost: paisa(100), discount: paisa(50) },
      { productId: b, qty: units(5), unitCost: paisa(10), discount: 0 },
    ],
    discount: paisa(100),
    vatAmount: paisa(75),
    otherCharges: paisa(300),
    receiveNow: true,
    note: null,
    ...over,
  };
}

describe('Purchases (FR-A3-02…05)', () => {
  it('FR-A3-02 / FR-A3-04 / FR-A3-05: received now and part-paid posts landed-cost stock, the supplier credit and a payment voucher', async () => {
    const actor = await admin();
    const [s, a, b] = [await supplier(), await product('A-1'), await product('B-1')];
    const p = await purchases.create(input(s, a, b, { payment: { amount: paisa(500), method: 'CASH', reference: null } }), actor);

    expect(p).toMatchObject({
      purchaseNo: 'PUR-2026-000001',
      subtotal: '1000.00',
      total: '1275.00', // 1000 − 100 + 75 + 300
      paidAmount: '500.00',
      due: '775.00',
      paymentStatus: 'PARTIAL',
      receiveStatus: 'RECEIVED',
    });
    // +200 net charges split by line value 950 : 50 → landed 1140/10 and 60/5; VAT left out.
    expect(p.items.map((i) => [i.lineTotal, i.landedUnitCost, i.receivedQty])).toEqual([
      ['950.00', '114.0000', '10.000'],
      ['50.00', '12.0000', '5.000'],
    ]);
    expect(await counters(a)).toEqual({ stockQty: units(10), avgCost: 1_140_000 });
    expect(await counters(b)).toEqual({ stockQty: units(5), avgCost: 120_000 });
    expect(await StockMovement.countDocuments({ type: 'PURCHASE_IN', 'ref.no': 'PUR-2026-000001' })).toBe(2);

    expect(p.payments).toEqual([expect.objectContaining({ paymentNo: 'PV-2026-000001', method: 'CASH', amount: '500.00' })]);
    expect(await Payment.countDocuments({ direction: 'OUT', partyType: 'SUPPLIER' })).toBe(1);
    expect(await ledger.balanceFromLedger('SUPPLIER', s)).toBe(paisa(775));
    expect((await Supplier.findById(s).lean())?.balance).toBe(paisa(775));
    expect(await AuditLog.countDocuments({ entity: 'Purchase', action: 'CREATE' })).toBe(1);

    const due = await purchases.create(input(s, a, b, { receiveNow: false }), actor);
    expect(due).toMatchObject({ purchaseNo: 'PUR-2026-000002', paymentStatus: 'DUE', receiveStatus: 'PENDING', payments: [] });
    const paid = await purchases.create(input(s, a, b, { payment: { amount: paisa(1275), method: 'BKASH', reference: 'TX1' } }), actor);
    expect(paid.paymentStatus).toBe('PAID');

    const listed = await purchases.list({ page: 1, limit: 25, paymentStatus: 'DUE' });
    expect(listed.rows.map((r) => r.purchaseNo)).toEqual(['PUR-2026-000002']);
    expect((await purchases.list({ page: 1, limit: 25, q: 'si-8' })).total).toBe(3);
  });

  it('FR-A3-02: refuses an inactive supplier or product, a fraction of a whole unit and paying more than the total', async () => {
    const actor = await admin();
    const [s, a, b] = [await supplier(), await product('A-2'), await product('B-2')];
    const off = await product('OFF-1', false, false);
    await Supplier.updateOne({ _id: s }, { isActive: false });
    await expect(purchases.create(input(s, a, b), actor)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await Supplier.updateOne({ _id: s }, { isActive: true });
    await expect(purchases.create(input(s, off, b), actor)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const half = input(s, a, b);
    half.items[0] = { productId: a, qty: 1500, unitCost: paisa(1), discount: 0 };
    await expect(purchases.create(half, actor)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(purchases.create(input(s, a, b, { payment: { amount: paisa(1276), method: 'CASH', reference: null } }), actor)).rejects.toMatchObject({ code: 'OVER_PAYMENT' });
    expect(await StockMovement.countDocuments()).toBe(0);
  });

  it('FR-A3-03: pending items come in by goods receipts, never more than ordered', async () => {
    const actor = await admin();
    const [s, a, b] = [await supplier(), await product('A-3'), await product('B-3')];
    const p = await purchases.create(input(s, a, b, { receiveNow: false }), actor);
    expect(await StockMovement.countDocuments()).toBe(0);
    const [itemA, itemB] = p.items;
    if (!itemA || !itemB) throw new Error('items missing');

    let pend = await purchases.pending({ page: 1, limit: 25 });
    expect(pend.total).toBe(2);
    await expect(purchases.receive(p.id, { date: '2026-12-02', lines: [{ itemId: itemA.id, qty: units(1) }] }, actor)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(purchases.receive(p.id, { date: '2026-12-04', lines: [{ itemId: itemA.id, qty: units(11) }] }, actor)).rejects.toMatchObject({ code: 'OVER_DELIVERY' });

    const first = await purchases.receive(p.id, { date: '2026-12-04', lines: [{ itemId: itemA.id, qty: units(4) }] }, actor);
    expect(first.receiveStatus).toBe('PARTIAL');
    expect(first.receipts).toEqual([expect.objectContaining({ receiptNo: 'GRN-2026-000001', lines: [{ itemId: itemA.id, qty: '4.000' }] })]);
    expect(await counters(a)).toEqual({ stockQty: units(4), avgCost: 1_140_000 });
    pend = await purchases.pending({ page: 1, limit: 25 });
    expect(pend.rows.find((r) => r.itemId === itemA.id)?.remainingQty).toBe('6.000');

    await expect(purchases.receive(p.id, { date: '2026-12-05', lines: [{ itemId: itemA.id, qty: units(7) }] }, actor)).rejects.toMatchObject({ code: 'OVER_DELIVERY' });
    const done = await purchases.receive(p.id, { date: '2026-12-05', lines: [{ itemId: itemA.id, qty: units(6) }, { itemId: itemB.id, qty: units(5) }] }, actor);
    expect(done.receiveStatus).toBe('RECEIVED');
    expect(done.items.map((i) => i.receivedQty)).toEqual(['10.000', '5.000']);
    expect((await purchases.pending({ page: 1, limit: 25 })).total).toBe(0);
    expect(await StockMovement.countDocuments({ 'ref.type': 'GOODS_RECEIPT', type: 'PURCHASE_IN' })).toBe(3);
    expect(await stock.findDrift()).toEqual([]);
  });

  it('void: stock goes back out, the credit is reversed and money paid stays as a supplier advance', async () => {
    const actor = await admin();
    const [s, a, b] = [await supplier(), await product('A-4'), await product('B-4')];
    const p = await purchases.create(input(s, a, b, { receiveNow: false, payment: { amount: paisa(500), method: 'CASH', reference: null } }), actor);
    const itemA = p.items[0];
    if (!itemA) throw new Error('item missing');
    await purchases.receive(p.id, { date: '2026-12-04', lines: [{ itemId: itemA.id, qty: units(4) }] }, actor);

    const voided = await purchases.voidPurchase(p.id, { reason: 'Entered twice' }, actor);
    expect(voided).toMatchObject({ status: 'VOIDED', void: { reason: 'Entered twice' } });
    expect((await counters(a))?.stockQty).toBe(0);
    expect(await GoodsReceipt.countDocuments({ status: 'VOIDED' })).toBe(1);
    expect(await ledger.balanceFromLedger('SUPPLIER', s)).toBe(-paisa(500)); // they owe us: an advance
    expect(await Payment.countDocuments({ status: 'ACTIVE' })).toBe(1);
    await expect(purchases.voidPurchase(p.id, { reason: 'again' }, actor)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
    await expect(purchases.receive(p.id, { date: '2026-12-05', lines: [{ itemId: itemA.id, qty: units(1) }] }, actor)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
    expect(await AuditLog.countDocuments({ entity: 'Purchase', action: 'VOID' })).toBe(1);

    // Stock already gone out → blocked, nothing changes.
    const sold = await purchases.create(input(s, a, b), actor);
    await withTx((session) =>
      stock.stockOut([{ product: a, qty: units(3) }], { type: 'SALE_OUT', ref: { type: 'TEST', id: new mongoose.Types.ObjectId(), no: 'T' }, date: '2026-12-06' }, session),
    );
    await expect(purchases.voidPurchase(sold.id, { reason: 'Wrong supplier' }, actor)).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      message: 'Stock from this purchase has been sold; adjust instead.',
    });
    expect((await purchases.get(sold.id)).status).toBe('ACTIVE');
    expect(await stock.findDrift()).toEqual([]);
  });
});
