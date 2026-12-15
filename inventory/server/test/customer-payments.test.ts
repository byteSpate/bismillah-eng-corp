import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import type { CreateReceiptInput } from '@shared/schemas/payments';
import { withTx } from '../src/lib/db';
import { Category } from '../src/modules/categories/category.model';
import { Customer } from '../src/modules/customers/customer.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import { LedgerEntry } from '../src/modules/ledger/ledger-entry.model';
import * as opening from '../src/modules/opening/opening.service';
import * as payments from '../src/modules/payments/payments.service';
import { Product } from '../src/modules/products/product.model';
import * as sales from '../src/modules/sales/sales.service';
import * as stock from '../src/modules/stock/stock.service';
import { Unit } from '../src/modules/units/unit.model';
import { createUser, useTestDb } from './helpers';

useTestDb();

const paisa = (n: number) => Math.round(n * 100);
const TODAY = todayBizDate();

async function stocked(): Promise<string> {
  const category = await Category.create({ name: 'Lighting' });
  const unit = await Unit.create({ name: 'Piece', shortName: 'pc', allowDecimals: false });
  const p = await Product.create({ code: 'LAMP', name: 'Lamp', nameLower: 'lamp', category: category._id, unit: unit._id, buyPrice: 0, shopPrice: paisa(100), wholesalePrice: paisa(90) });
  await withTx((session) => stock.stockIn([{ product: p._id, qty: 100_000, unitCost: 600_000 }], { type: 'OPENING', ref: { type: 'OPENING', id: p._id, no: 'OPENING' }, date: '2026-12-01' }, session));
  return String(p._id);
}
async function customer(code = 'CUS-000001', openingDue = 0): Promise<string> {
  const c = await Customer.create({ code, name: `Customer ${code}`, nameLower: `customer ${code.toLowerCase()}`, type: 'RETAIL', openingDue });
  return String(c._id);
}
async function actorOf(role: 'ADMIN' | 'MANAGER' | 'SHOWROOM_STAFF') {
  const u = await createUser(role);
  return { id: u.id, role: u.role };
}
/** A sale of `qty` lamps at ৳100 on credit (nothing paid now). */
async function saleOnCredit(customerId: string, productId: string, qty: number, actor: { id: string; role: 'ADMIN' | 'MANAGER' | 'SHOWROOM_STAFF' }, date = TODAY) {
  return sales.create(
    { date, customerId, walkIn: { name: null, phone: null }, items: [{ productId, qty: qty * 1000, unitPrice: paisa(100), discount: 0 }], discount: 0, vatRate: 0, extraCharges: 0, payments: [], note: null, confirmOverLimit: false },
    actor,
  );
}
const receipt = (customerId: string, amount: number, allocations: CreateReceiptInput['allocations'], over: Partial<CreateReceiptInput> = {}): CreateReceiptInput => ({
  direction: 'IN',
  customerId,
  date: TODAY,
  method: 'CASH',
  amount: paisa(amount),
  reference: null,
  note: null,
  allocations,
  ...over,
});
const balanceOf = async (id: string) => (await Customer.findById(id, { balance: 1 }).lean())?.balance;

describe('Customer payments (FR-A4-06)', () => {
  it('FR-A4-06 / FR-A4-08 a later payment pays sales oldest first, leaves credit, and that credit pays a later sale', async () => {
    const staff = await actorOf('SHOWROOM_STAFF');
    const admin = await actorOf('ADMIN'); // staff only see today's sales
    const lamp = await stocked();
    const c = await customer();
    const first = await saleOnCredit(c, lamp, 3, admin, '2026-12-02');
    const second = await saleOnCredit(c, lamp, 2, staff);
    expect(await balanceOf(c)).toBe(paisa(500));

    const dues = await payments.customerDues(c);
    expect(dues.sales.map((s) => [s.saleNo, s.due])).toEqual([
      [first.saleNo, '300.00'],
      [second.saleNo, '200.00'],
    ]);

    const r = await payments.receive(receipt(c, 450, [{ docType: 'SALE', docId: first.id, amount: paisa(300) }, { docType: 'SALE', docId: second.id, amount: paisa(100) }]), staff);
    expect(r).toMatchObject({ direction: 'IN', partyType: 'CUSTOMER', amount: '450.00', allocated: '400.00', unallocated: '50.00' });
    expect(r.paymentNo).toMatch(/^MR-/);
    expect(r.allocations.map((a) => a.no)).toEqual([first.saleNo, second.saleNo]);
    expect((await sales.get(first.id, admin)).paymentStatus).toBe('PAID');
    expect(await sales.get(second.id, staff)).toMatchObject({ paymentStatus: 'PARTIAL', due: '100.00' });
    expect(await balanceOf(c)).toBe(paisa(50));
    expect(await ledger.balanceFromLedger('CUSTOMER', c)).toBe(paisa(50));
    expect(await payments.customerDues(c)).toMatchObject({ credit: '50.00', balance: '50.00' });

    // The credit pays part of the second sale: no new money, no ledger entry.
    const before = await LedgerEntry.countDocuments();
    const used = await payments.receive(receipt(c, 50, [{ docType: 'SALE', docId: second.id, amount: paisa(50) }], { method: 'CREDIT_BALANCE' }), staff);
    expect(used.unallocated).toBe('0.00');
    expect(await LedgerEntry.countDocuments()).toBe(before);
    expect(await payments.customerDues(c)).toMatchObject({ credit: '0.00', balance: '50.00' });
    await expect(payments.receive(receipt(c, 1, [{ docType: 'SALE', docId: second.id, amount: paisa(1) }], { method: 'CREDIT_BALANCE' }), staff)).rejects.toMatchObject({
      code: 'OVER_PAYMENT',
    });

    // Paying more than is due, a sale of another customer, or a date before the sale is refused.
    await expect(payments.receive(receipt(c, 60, [{ docType: 'SALE', docId: second.id, amount: paisa(60) }]), staff)).rejects.toMatchObject({ code: 'OVER_PAYMENT' });
    const other = await customer('CUS-000002');
    const theirs = await saleOnCredit(other, lamp, 1, staff);
    await expect(payments.receive(receipt(c, 100, [{ docType: 'SALE', docId: theirs.id, amount: paisa(100) }]), staff)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(payments.receive(receipt(c, 10, [{ docType: 'SALE', docId: second.id, amount: paisa(10) }], { date: '2026-12-01' }), staff)).rejects.toMatchObject({
      details: [{ path: 'date' }],
    });
  });

  it('takes payment of the opening due once the opening balance is locked', async () => {
    const admin = await actorOf('ADMIN');
    const c = await customer('CUS-000001', paisa(700));
    const openingRow = { docType: 'OPENING' as const, docId: c, amount: paisa(300) };
    await expect(payments.receive(receipt(c, 300, [openingRow]), admin)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' }); // not locked
    await opening.putLines({ lines: [{ productId: await stocked(), qty: 1000, unitCost: paisa(1) }] }, admin);
    await opening.lock(admin);
    expect((await payments.customerDues(c)).opening).toEqual({ due: '700.00', paid: '0.00', left: '700.00' });
    await payments.receive(receipt(c, 300, [openingRow]), admin);
    expect((await payments.customerDues(c)).opening).toEqual({ due: '700.00', paid: '300.00', left: '400.00' });
    expect(await balanceOf(c)).toBe(paisa(400));
    await expect(payments.receive(receipt(c, 401, [{ ...openingRow, amount: paisa(401) }]), admin)).rejects.toMatchObject({ code: 'OVER_PAYMENT' });
  });

  it('two receipts against the same due at once: one succeeds', async () => {
    const staff = await actorOf('SHOWROOM_STAFF');
    const lamp = await stocked();
    const c = await customer();
    const sale = await saleOnCredit(c, lamp, 1, staff);
    const pay = () => payments.receive(receipt(c, 100, [{ docType: 'SALE', docId: sale.id, amount: paisa(100) }]), staff);
    const results = await Promise.allSettled([pay(), pay()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await balanceOf(c)).toBe(0);
    expect(await ledger.balanceFromLedger('CUSTOMER', c)).toBe(0);
  });

  it('voiding a receipt makes its sales due again; credit already used, or a walk-in receipt, blocks it; a sale void keeps receipts that hold credit', async () => {
    const admin = await actorOf('ADMIN');
    const lamp = await stocked();
    const c = await customer();
    const sale = await saleOnCredit(c, lamp, 2, admin);
    const r = await payments.receive(receipt(c, 250, [{ docType: 'SALE', docId: sale.id, amount: paisa(200) }]), admin);

    // The sale can't be voided while its receipt also holds ৳50 of credit.
    await expect(sales.voidSale(sale.id, { reason: 'Wrong customer' }, admin)).rejects.toMatchObject({ message: expect.stringContaining('also holds the customer') });

    const later = await saleOnCredit(c, lamp, 1, admin);
    await payments.receive(receipt(c, 50, [{ docType: 'SALE', docId: later.id, amount: paisa(50) }], { method: 'CREDIT_BALANCE' }), admin);
    await expect(payments.voidPayment(r.id, { reason: 'Bounced cheque' }, admin)).rejects.toMatchObject({ message: expect.stringContaining('already been used') });

    const used = (await payments.list({ page: 1, limit: 25, direction: 'IN', customerId: c })).rows.find((x) => x.method === 'CREDIT_BALANCE');
    await payments.voidPayment(used?.id ?? '', { reason: 'Undo credit use' }, admin);
    const voided = await payments.voidPayment(r.id, { reason: 'Bounced cheque' }, admin);
    expect(voided.status).toBe('VOIDED');
    expect(await sales.get(sale.id, admin)).toMatchObject({ paymentStatus: 'DUE', due: '200.00' });
    expect(await balanceOf(c)).toBe(paisa(300));
    expect(await ledger.balanceFromLedger('CUSTOMER', c)).toBe(paisa(300));

    const walkIn = await sales.create(
      { date: TODAY, customerId: null, walkIn: { name: null, phone: null }, items: [{ productId: lamp, qty: 1000, unitPrice: paisa(100), discount: 0 }], discount: 0, vatRate: 0, extraCharges: 0, payments: [{ method: 'CASH', amount: paisa(100), reference: null }], note: null, confirmOverLimit: false },
      admin,
    );
    await expect(payments.voidPayment(walkIn.payments[0]?.id ?? '', { reason: 'x'.repeat(5) }, admin)).rejects.toMatchObject({ message: expect.stringContaining('Void the sale or exchange instead') });
  });
});
