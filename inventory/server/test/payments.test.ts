import { describe, expect, it } from 'vitest';
import type { CreatePaymentInput } from '@shared/schemas/payments';
import type { CreatePurchaseInput } from '@shared/schemas/purchases';
import { Category } from '../src/modules/categories/category.model';
import { LedgerEntry } from '../src/modules/ledger/ledger-entry.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import * as opening from '../src/modules/opening/opening.service';
import * as payments from '../src/modules/payments/payments.service';
import { Product } from '../src/modules/products/product.model';
import * as purchases from '../src/modules/purchases/purchases.service';
import { Supplier } from '../src/modules/suppliers/supplier.model';
import { Unit } from '../src/modules/units/unit.model';
import { createUser, useTestDb } from './helpers';

useTestDb();

const paisa = (n: number) => n * 100; // ৳n as Money
const units = (n: number) => n * 1000;

async function product(code: string) {
  const category = await Category.create({ name: `Cat ${code}` });
  const unit = await Unit.create({ name: `Unit ${code}`, shortName: `u-${code}`, allowDecimals: false });
  const p = await Product.create({ code, name: `Product ${code}`, nameLower: `product ${code.toLowerCase()}`, category: category._id, unit: unit._id, buyPrice: 0, shopPrice: 0, wholesalePrice: 0 });
  return String(p._id);
}
async function supplier(code = 'SUP-000001', openingPayable = 0) {
  const s = await Supplier.create({ code, name: `Supplier ${code}`, nameLower: `supplier ${code.toLowerCase()}`, openingPayable });
  return String(s._id);
}
async function admin() {
  const u = await createUser('ADMIN');
  return { id: u.id, role: u.role };
}
type Actor = Awaited<ReturnType<typeof admin>>;

/** A purchase of `total` taka (one line, received now) dated `date`, on credit unless `paidNow`. */
async function purchase(actor: Actor, supplierId: string, productId: string, total: number, date = '2026-12-03', paidNow = 0) {
  const input: CreatePurchaseInput = {
    supplierId,
    date,
    supplierInvoiceNo: null,
    items: [{ productId, qty: units(1), unitCost: paisa(total), discount: 0 }],
    discount: 0,
    vatAmount: 0,
    otherCharges: 0,
    receiveNow: true,
    note: null,
    ...(paidNow ? { payment: { amount: paisa(paidNow), method: 'CASH' as const, reference: null } } : {}),
  };
  return purchases.create(input, actor);
}

function pay(supplierId: string, amount: number, allocations: CreatePaymentInput['allocations'], over: Partial<CreatePaymentInput> = {}): CreatePaymentInput {
  return { direction: 'OUT', supplierId, date: '2026-12-10', method: 'CASH', amount: paisa(amount), reference: null, note: null, allocations, ...over };
}
const toPurchase = (docId: string, amount: number) => ({ docType: 'PURCHASE' as const, docId, amount: paisa(amount) });
const balanceOf = async (id: string) => (await Supplier.findById(id, { balance: 1 }).lean())?.balance;

describe('Supplier payments (FR-A3-04, FR-A3-05)', () => {
  it('FR-A3-04 / FR-A3-05: a later payment pays purchases, leaves the rest as an advance and posts one PAYMENT_OUT', async () => {
    const actor = await admin();
    const [s, a] = [await supplier(), await product('A-1')];
    const p1 = await purchase(actor, s, a, 1000, '2026-12-01');
    const p2 = await purchase(actor, s, a, 500, '2026-12-02', 100);

    const v = await payments.create(pay(s, 1600, [toPurchase(p1.id, 1000), toPurchase(p2.id, 300)], { reference: 'CHQ-1' }), actor);
    expect(v).toMatchObject({ paymentNo: 'PV-2026-000002', amount: '1600.00', allocated: '1300.00', unallocated: '300.00', status: 'ACTIVE', reference: 'CHQ-1' });
    expect(v.allocations.map((x) => [x.no, x.amount])).toEqual([
      [p1.purchaseNo, '1000.00'],
      [p2.purchaseNo, '300.00'],
    ]);
    expect(await purchases.get(p1.id)).toMatchObject({ paidAmount: '1000.00', due: '0.00', paymentStatus: 'PAID' });
    expect(await purchases.get(p2.id)).toMatchObject({ paidAmount: '400.00', due: '100.00', paymentStatus: 'PARTIAL' });

    // 1500 bought − 100 paid now − 1600 paid later = −200: 300 paid ahead, less the 100 still due.
    expect(await balanceOf(s)).toBe(paisa(-200));
    expect(await ledger.balanceFromLedger('SUPPLIER', s)).toBe(paisa(-200));
    expect(await payments.advanceOf(s)).toBe(paisa(300));
    expect(await LedgerEntry.countDocuments({ kind: 'PAYMENT_OUT', 'ref.no': v.paymentNo, debit: paisa(1600) })).toBe(1);

    const d = await payments.dues(s);
    expect(d).toMatchObject({ balance: '-200.00', advance: '300.00', opening: null });
    expect(d.purchases.map((x) => [x.purchaseNo, x.due])).toEqual([[p2.purchaseNo, '100.00']]);
  });

  it('FR-A3-04: paying more than is owed, another supplier’s purchase, a voided one or before its date is refused', async () => {
    const actor = await admin();
    const [s, other, a] = [await supplier(), await supplier('SUP-000002'), await product('A-1')];
    const p = await purchase(actor, s, a, 1000);
    const theirs = await purchase(actor, other, a, 1000);

    await expect(payments.create(pay(s, 2000, [toPurchase(p.id, 1001)]), actor)).rejects.toMatchObject({ code: 'OVER_PAYMENT' });
    await expect(payments.create(pay(s, 500, [toPurchase(theirs.id, 500)]), actor)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(payments.create(pay(s, 500, [toPurchase(p.id, 500)], { date: '2026-12-02' }), actor)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await purchases.voidPurchase(theirs.id, { reason: 'Wrong supplier' }, actor);
    await expect(payments.create(pay(other, 500, [toPurchase(theirs.id, 500)]), actor)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    // Nothing was half-saved.
    expect(await purchases.get(p.id)).toMatchObject({ paidAmount: '0.00' });
    expect(await LedgerEntry.countDocuments({ kind: 'PAYMENT_OUT' })).toBe(0);
  });

  it('pays the opening payable like a purchase once the opening balance is locked; the payable can’t then drop below what was paid', async () => {
    const actor = await admin();
    const s = await supplier('SUP-000001', paisa(1200));
    const opening1 = { docType: 'OPENING' as const, docId: s, amount: paisa(500) };
    await expect(payments.create(pay(s, 500, [opening1]), actor)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' }); // not locked

    await opening.putLines({ lines: [{ productId: await product('X-1'), qty: units(1), unitCost: paisa(1) }] }, actor);
    await opening.lock(actor);
    expect((await payments.dues(s)).opening).toEqual({ payable: '1200.00', paid: '0.00', due: '1200.00' });

    const v = await payments.create(pay(s, 500, [opening1]), actor);
    expect(v.allocations[0]).toMatchObject({ docType: 'OPENING', no: 'Opening payable', date: null, amount: '500.00' });
    expect((await payments.dues(s)).opening).toEqual({ payable: '1200.00', paid: '500.00', due: '700.00' });
    expect(await payments.advanceOf(s)).toBe(0);
    expect(await balanceOf(s)).toBe(paisa(700));
    await expect(payments.create(pay(s, 800, [{ ...opening1, amount: paisa(701) }]), actor)).rejects.toMatchObject({ code: 'OVER_PAYMENT' });
    await expect(payments.create(pay(s, 100, [{ ...opening1, docId: await supplier('SUP-000009') }]), actor)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    const reason = 'Supplier statement differs';
    await expect(opening.change({ target: 'SUPPLIER', supplierId: s, amount: paisa(400), reason }, actor)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
    await opening.change({ target: 'SUPPLIER', supplierId: s, amount: paisa(500), reason }, actor);
    expect((await payments.dues(s)).opening).toBeNull(); // fully paid
    expect(await balanceOf(s)).toBe(0);
  });

  it('a CREDIT_BALANCE payment uses an advance (incl. money left on a voided purchase) with no ledger entry, never more than there is', async () => {
    const actor = await admin();
    const [s, a] = [await supplier(), await product('A-1')];
    const voided = await purchase(actor, s, a, 400, '2026-12-01', 400);
    await purchases.voidPurchase(voided.id, { reason: 'Goods never came' }, actor);
    expect(await payments.advanceOf(s)).toBe(paisa(400));
    await payments.create(pay(s, 100, []), actor); // an advance with nothing to pay yet
    expect(await payments.advanceOf(s)).toBe(paisa(500));

    const p = await purchase(actor, s, a, 800, '2026-12-05');
    const entriesBefore = await LedgerEntry.countDocuments();
    await expect(payments.create(pay(s, 501, [toPurchase(p.id, 501)], { method: 'CREDIT_BALANCE' }), actor)).rejects.toMatchObject({ code: 'OVER_PAYMENT' });
    const used = await payments.create(pay(s, 500, [toPurchase(p.id, 500)], { method: 'CREDIT_BALANCE' }), actor);
    expect(used).toMatchObject({ method: 'CREDIT_BALANCE', allocated: '500.00', unallocated: '0.00' });
    expect(await LedgerEntry.countDocuments()).toBe(entriesBefore);
    expect(await purchases.get(p.id)).toMatchObject({ paidAmount: '500.00', paymentStatus: 'PARTIAL' });
    expect(await payments.advanceOf(s)).toBe(0);
    expect(await balanceOf(s)).toBe(paisa(300)); // 800 owed − 500 already paid ahead
    expect(await ledger.balanceFromLedger('SUPPLIER', s)).toBe(paisa(300));
  });

  it('voiding a payment makes its purchases due again and reverses its debit; an advance already used blocks it', async () => {
    const actor = await admin();
    const [s, a] = [await supplier(), await product('A-1')];
    const p1 = await purchase(actor, s, a, 1000, '2026-12-01');
    const p2 = await purchase(actor, s, a, 300, '2026-12-02');
    const cash = await payments.create(pay(s, 1300, [toPurchase(p1.id, 1000)]), actor); // 300 left over
    const used = await payments.create(pay(s, 300, [toPurchase(p2.id, 300)], { method: 'CREDIT_BALANCE' }), actor);

    await expect(payments.voidPayment(cash.id, { reason: 'Cheque bounced' }, actor)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
    expect(await purchases.get(p1.id)).toMatchObject({ paymentStatus: 'PAID' }); // rolled back

    expect(await payments.voidPayment(used.id, { reason: 'Undo the advance' }, actor)).toMatchObject({ status: 'VOIDED', void: { reason: 'Undo the advance' } });
    expect(await purchases.get(p2.id)).toMatchObject({ paidAmount: '0.00', paymentStatus: 'DUE' });
    const voided = await payments.voidPayment(cash.id, { reason: 'Cheque bounced' }, actor);
    expect(voided.status).toBe('VOIDED');
    expect(await purchases.get(p1.id)).toMatchObject({ paidAmount: '0.00', paymentStatus: 'DUE' });
    expect(await balanceOf(s)).toBe(paisa(1300));
    expect(await ledger.balanceFromLedger('SUPPLIER', s)).toBe(paisa(1300));
    expect(await LedgerEntry.countDocuments({ kind: 'VOID_REVERSAL', 'ref.no': cash.paymentNo, credit: paisa(1300) })).toBe(1);
    await expect(payments.voidPayment(cash.id, { reason: 'Again' }, actor)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  });

  it('two advance payments racing for the same advance: exactly one succeeds', async () => {
    const actor = await admin();
    const [s, a] = [await supplier(), await product('A-1')];
    await payments.create(pay(s, 500, []), actor);
    const p1 = await purchase(actor, s, a, 500, '2026-12-05');
    const p2 = await purchase(actor, s, a, 500, '2026-12-05');
    const results = await Promise.allSettled([
      payments.create(pay(s, 500, [toPurchase(p1.id, 500)], { method: 'CREDIT_BALANCE' }), actor),
      payments.create(pay(s, 500, [toPurchase(p2.id, 500)], { method: 'CREDIT_BALANCE' }), actor),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await payments.advanceOf(s)).toBe(0);
  });
});
