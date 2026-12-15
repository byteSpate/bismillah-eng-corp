import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import type { CreateExchangeInput } from '@shared/schemas/exchanges';
import type { CreateSaleInput } from '@shared/schemas/sales';
import { withTx } from '../src/lib/db';
import { Category } from '../src/modules/categories/category.model';
import { Customer } from '../src/modules/customers/customer.model';
import { Damage } from '../src/modules/damages/damage.model';
import * as damages from '../src/modules/damages/damages.service';
import * as exchanges from '../src/modules/exchanges/exchanges.service';
import { LedgerEntry } from '../src/modules/ledger/ledger-entry.model';
import { Notification } from '../src/modules/notifications/notification.model';
import { Payment } from '../src/modules/payments/payment.model';
import * as payments from '../src/modules/payments/payments.service';
import { Product } from '../src/modules/products/product.model';
import * as refunds from '../src/modules/refunds/refunds.service';
import { Sale } from '../src/modules/sales/sale.model';
import * as sales from '../src/modules/sales/sales.service';
import * as stock from '../src/modules/stock/stock.service';
import { Unit } from '../src/modules/units/unit.model';
import { createUser, useTestDb } from './helpers';

useTestDb();

const paisa = (n: number) => Math.round(n * 100);
const units = (n: number) => Math.round(n * 1000);
const TODAY = todayBizDate();

/** A product (pc) with `qty` in stock at ৳60, shop price `shop`. */
async function product(code: string, qty: number, shop = 100): Promise<string> {
  const category = await Category.create({ name: `Cat ${code}` });
  const unit = await Unit.create({ name: `Unit ${code}`, shortName: `pc-${code}`, allowDecimals: false });
  const p = await Product.create({
    code,
    name: `Product ${code}`,
    nameLower: code.toLowerCase(),
    category: category._id,
    unit: unit._id,
    buyPrice: 0,
    shopPrice: paisa(shop),
    wholesalePrice: paisa(shop),
  });
  if (qty) {
    await withTx((session) =>
      stock.stockIn([{ product: p._id, qty: units(qty), unitCost: 600_000 }], { type: 'OPENING', ref: { type: 'OPENING', id: p._id, no: 'OPENING' }, date: '2026-12-01' }, session),
    );
  }
  return String(p._id);
}
async function customer(code: string): Promise<string> {
  const c = await Customer.create({
    code,
    name: `Customer ${code}`,
    nameLower: `customer ${code.toLowerCase()}`,
    type: 'RETAIL',
    phone: `0181${code.replace(/\D/g, '').padStart(7, '0')}`,
  });
  return String(c._id);
}
async function actorOf(role: 'ADMIN' | 'MANAGER' | 'SHOWROOM_STAFF') {
  const u = await createUser(role);
  return { id: u.id, role: u.role };
}
const sale = (over: Partial<CreateSaleInput> & Pick<CreateSaleInput, 'items'>): CreateSaleInput => ({
  date: TODAY,
  customerId: null,
  walkIn: { name: null, phone: null },
  discount: 0,
  vatRate: 0,
  extraCharges: 0,
  payments: [],
  note: null,
  confirmOverLimit: false,
  ...over,
});
const exchange = (saleId: string, over: Partial<CreateExchangeInput> & Pick<CreateExchangeInput, 'returnLines' | 'settlement'>): CreateExchangeInput => ({
  saleId,
  date: TODAY,
  issueLines: [],
  payments: [],
  newCustomer: null,
  reason: null,
  confirmOverLimit: false,
  ...over,
});
const cash = (taka: number) => [{ method: 'CASH' as const, amount: paisa(taka), reference: null }];
const counters = async (id: string) => {
  const p = await Product.findById(id, { stockQty: 1, damagedQty: 1 }).lean();
  return [p?.stockQty, p?.damagedQty];
};

describe('Exchange and refunds (FR-A5-01…04)', () => {
  it('FR-A5-01 FR-A5-02 FR-A5-03 FR-A5-04 returns at the paid share, good to stock, faulty to damage, the difference to credit or a refund request', async () => {
    const staff = await actorOf('SHOWROOM_STAFF');
    const admin = await actorOf('ADMIN');
    const lamp = await product('LAMP', 10);
    const bulb = await product('BULB', 10, 50);
    const c = await customer('CUS-000001');
    // 2 lamps at ৳100, ৳20 off the invoice, 15% VAT: 180 + 27 = ৳207, paid in full.
    const s = await sales.create(
      sale({ customerId: c, items: [{ productId: lamp, qty: units(2), unitPrice: paisa(100), discount: 0 }], discount: paisa(20), vatRate: 1500, payments: cash(207) }),
      staff,
    );
    const [found] = await exchanges.returnable(s.saleNo);
    expect(found?.lines[0]).toMatchObject({ qty: '2.000', returnable: '2.000', net: '207.00' });
    const itemId = found?.lines[0]?.saleItemId ?? '';

    // One lamp back (worth ৳103.50) for a bulb at ৳50 + 15% VAT (৳57.50): ৳46 is the customer's credit.
    const swap = await exchanges.create(
      exchange(s.id, {
        returnLines: [{ saleItemId: itemId, qty: units(1), condition: 'GOOD' }],
        issueLines: [{ productId: bulb, qty: units(1), unitPrice: paisa(50) }],
        settlement: 'CUSTOMER_CREDIT',
      }),
      staff,
    );
    expect(swap).toMatchObject({ returnTotal: '103.50', issueSubtotal: '50.00', issueVat: '7.50', issueTotal: '57.50', difference: '-46.00', settlement: 'CUSTOMER_CREDIT', paymentStatus: 'PAID' });
    expect(swap.exchangeNo).toMatch(/^EXC-\d{4}-\d{6}$/);
    expect(await counters(lamp)).toEqual([units(9), 0]);
    expect(await counters(bulb)).toEqual([units(9), 0]);
    expect((await Sale.findById(s.id).lean())?.items[0]?.returnedQty).toBe(units(1));
    expect(await LedgerEntry.findOne({ kind: 'EXCHANGE_DIFF' }).lean()).toMatchObject({ credit: paisa(46), debit: 0 });
    expect(await payments.customerDues(c)).toMatchObject({ credit: '46.00', balance: '-46.00' });

    // A settlement that no longer matches the difference is refused.
    await expect(exchanges.create(exchange(s.id, { returnLines: [{ saleItemId: itemId, qty: units(1), condition: 'GOOD' }], settlement: 'EVEN' }), staff)).rejects.toMatchObject({
      code: 'BUSINESS_RULE',
      details: [{ path: 'settlement' }],
    });

    // The other lamp comes back broken, with nothing taken: ৳103.50 asked back in cash.
    const back = await exchanges.create(
      exchange(s.id, {
        returnLines: [{ saleItemId: itemId, qty: units(1), condition: 'FAULTY', damageType: 'BROKEN' }],
        settlement: 'REFUND_REQUESTED',
        reason: 'Cracked base',
      }),
      staff,
    );
    expect(back).toMatchObject({ returnTotal: '103.50', difference: '-103.50', refund: { status: 'REQUESTED' } });
    expect(back.returnLines[0]?.damage?.damageNo).toMatch(/^DMG-/);
    expect(await counters(lamp)).toEqual([units(9), units(1)]);
    expect(await Damage.findOne({ source: 'EXCHANGE' }).lean()).toMatchObject({ qty: units(1), unitCost: 600_000, state: 'HELD', type: 'BROKEN' });
    // The waiting request holds its money: the credit is still ৳46.
    expect(await payments.customerDues(c)).toMatchObject({ credit: '46.00', balance: '-149.50' });
    expect(await Notification.countDocuments({ user: admin.id, kind: 'REFUND_REQUESTED' })).toBe(1);

    // Nothing more can come back.
    await expect(exchanges.create(exchange(s.id, { returnLines: [{ saleItemId: itemId, qty: units(1), condition: 'GOOD' }], settlement: 'CUSTOMER_CREDIT' }), staff)).rejects.toMatchObject({
      code: 'OVER_RETURN',
      details: [{ path: 'returnLines.0.qty', message: 'All of it has already come back' }],
    });

    // Admin approves: a refund voucher pays it out and the customer's balance moves back.
    const refundId = back.refund?.id ?? '';
    const approved = await refunds.approve(refundId, { method: 'CASH', reference: null, date: null }, admin);
    expect(approved).toMatchObject({ status: 'APPROVED', amount: '103.50', payment: { method: 'CASH' } });
    expect(approved.payment?.paymentNo).toMatch(/^PV-/);
    expect(await Payment.findById(approved.payment?.id).lean()).toMatchObject({ direction: 'OUT', partyType: 'CUSTOMER', amount: paisa(103.5) });
    expect(await payments.customerDues(c)).toMatchObject({ credit: '46.00', balance: '-46.00' });
    await expect(refunds.approve(refundId, { method: 'CASH', reference: null, date: null }, admin)).rejects.toMatchObject({ code: 'ALREADY_DECIDED' });
    await expect(payments.voidPayment(approved.payment?.id ?? '', { reason: 'Wrong one' }, admin)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });

    // A refund of stored credit: not more than the credit; rejected, it stays as credit.
    await expect(refunds.request({ customerId: c, amount: paisa(50), reason: 'Moving away' }, staff)).rejects.toMatchObject({
      code: 'OVER_PAYMENT',
      details: [{ path: 'amount' }],
    });
    const asked = await refunds.request({ customerId: c, amount: paisa(40), reason: 'Moving away' }, staff);
    expect(await payments.customerDues(c)).toMatchObject({ credit: '6.00' });
    await refunds.reject(asked.id, { note: 'Use it on the next purchase' }, admin);
    expect(await payments.customerDues(c)).toMatchObject({ credit: '46.00', balance: '-46.00' });
    expect(await Notification.countDocuments({ user: staff.id, kind: 'REFUND_DECIDED' })).toBe(2);
    expect(await stock.findDrift()).toEqual([]);
  });

  it('FR-A5-03 a walk-in pays the difference in full, or is added as a customer to be owed money; short stock is refused at the line', async () => {
    const staff = await actorOf('SHOWROOM_STAFF');
    const lamp = await product('LAMP', 10);
    const fan = await product('FAN', 1, 300);
    const s = await sales.create(sale({ items: [{ productId: lamp, qty: units(3), unitPrice: paisa(100), discount: 0 }], payments: cash(300) }), staff);
    const itemId = s.items[0]?.id ?? '';
    const back = (qty: number) => [{ saleItemId: itemId, qty: units(qty), condition: 'GOOD' as const }];

    // A lamp for a fan: ৳200 more. Part-paid is refused for a walk-in; paid in full is a receipt with no ledger.
    const forFan = { returnLines: back(1), issueLines: [{ productId: fan, qty: units(1), unitPrice: paisa(300) }], settlement: 'CUSTOMER_PAYS' as const };
    await expect(exchanges.create(exchange(s.id, { ...forFan, payments: cash(100) }), staff)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
    const paid = await exchanges.create(exchange(s.id, { ...forFan, payments: [{ method: 'BKASH', amount: paisa(200), reference: 'TX1' }] }), staff);
    expect(paid).toMatchObject({ difference: '200.00', paidAmount: '200.00', due: '0.00', paymentStatus: 'PAID', customer: null });
    expect(paid.payments).toHaveLength(1);
    expect(await LedgerEntry.countDocuments({})).toBe(0);

    // No fan left to give.
    await expect(exchanges.create(exchange(s.id, { ...forFan, payments: cash(200) }), staff)).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: [{ path: 'issueLines.0.qty' }],
    });

    // A lamp back for nothing: the walk-in must be named, and becomes a customer with the credit.
    await expect(exchanges.create(exchange(s.id, { returnLines: back(1), settlement: 'CUSTOMER_CREDIT' }), staff)).rejects.toMatchObject({
      details: [{ path: 'newCustomer.name' }],
    });
    const credited = await exchanges.create(
      exchange(s.id, { returnLines: back(1), settlement: 'CUSTOMER_CREDIT', newCustomer: { name: 'Rahim', phone: '01712345678' } }),
      staff,
    );
    expect(credited.customer).toMatchObject({ name: 'Rahim', phone: '01712345678' });
    expect(await payments.customerDues(credited.customer?.id ?? '')).toMatchObject({ credit: '100.00', balance: '-100.00' });
    // The same phone again reuses that customer.
    const again = await exchanges.create(
      exchange(s.id, { returnLines: back(1), settlement: 'CUSTOMER_CREDIT', newCustomer: { name: 'R. Uddin', phone: '01712345678' } }),
      staff,
    );
    expect(again.customer?.id).toBe(credited.customer?.id);
    expect(await payments.customerDues(credited.customer?.id ?? '')).toMatchObject({ credit: '200.00' });
    expect(await stock.findDrift()).toEqual([]);
  });

  it('Admin voids an exchange: stock, damage, returned qty, receipts and ledger all undone; the sale can then be voided', async () => {
    const staff = await actorOf('SHOWROOM_STAFF');
    const admin = await actorOf('ADMIN');
    const lamp = await product('LAMP', 10);
    const fan = await product('FAN', 5, 300);
    const c = await customer('CUS-000002');
    const s = await sales.create(sale({ customerId: c, items: [{ productId: lamp, qty: units(2), unitPrice: paisa(100), discount: 0 }] }), staff);
    const itemId = s.items[0]?.id ?? '';

    // A defective lamp for a fan: ৳200 more, ৳150 paid now, ৳50 due, then paid by a receipt.
    const x = await exchanges.create(
      exchange(s.id, {
        returnLines: [{ saleItemId: itemId, qty: units(1), condition: 'FAULTY', damageType: 'DEFECTIVE' }],
        issueLines: [{ productId: fan, qty: units(1), unitPrice: paisa(300) }],
        settlement: 'CUSTOMER_PAYS',
        payments: cash(150),
      }),
      staff,
    );
    expect(x).toMatchObject({ difference: '200.00', paidAmount: '150.00', due: '50.00', paymentStatus: 'PARTIAL' });
    expect((await payments.customerDues(c)).exchanges).toEqual([expect.objectContaining({ exchangeNo: x.exchangeNo, due: '50.00' })]);
    const later = await payments.receive(
      { direction: 'IN', customerId: c, date: TODAY, method: 'CASH', amount: paisa(50), reference: null, note: null, allocations: [{ docType: 'EXCHANGE', docId: x.id, amount: paisa(50) }] },
      staff,
    );
    expect(await exchanges.get(x.id, admin)).toMatchObject({ paidAmount: '200.00', paymentStatus: 'PAID' });

    await expect(sales.voidSale(s.id, { reason: 'Wrong customer' }, admin)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
    // Voiding the later receipt makes that part due again; voiding the exchange undoes the rest.
    await payments.voidPayment(later.id, { reason: 'Re-do' }, admin);
    expect(await exchanges.get(x.id, admin)).toMatchObject({ paidAmount: '150.00', paymentStatus: 'PARTIAL' });
    const voided = await exchanges.voidExchange(x.id, { reason: 'Keyed against the wrong sale' }, admin);
    expect(voided).toMatchObject({ status: 'VOIDED', void: { reason: 'Keyed against the wrong sale' } });
    expect(voided.payments.map((p) => p.status)).toEqual(['VOIDED', 'VOIDED']);
    expect(await counters(lamp)).toEqual([units(8), 0]);
    expect(await counters(fan)).toEqual([units(5), 0]);
    expect((await Sale.findById(s.id).lean())?.items[0]?.returnedQty).toBe(0);
    expect(await Damage.findOne({ exchange: x.id }).lean()).toMatchObject({ status: 'VOIDED' });
    expect(await payments.customerDues(c)).toMatchObject({ balance: '200.00', credit: '0.00' });
    await expect(exchanges.voidExchange(x.id, { reason: 'Again' }, admin)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
    await sales.voidSale(s.id, { reason: 'Wrong customer' }, admin);
    expect(await stock.findDrift()).toEqual([]);
  });

  it('A waiting refund or a decided damage blocks voiding the exchange', async () => {
    const staff = await actorOf('SHOWROOM_STAFF');
    const admin = await actorOf('ADMIN');
    const lamp = await product('LAMP', 10);
    const c = await customer('CUS-000003');
    const s = await sales.create(sale({ customerId: c, items: [{ productId: lamp, qty: units(2), unitPrice: paisa(100), discount: 0 }], payments: cash(200) }), staff);
    const itemId = s.items[0]?.id ?? '';
    const asked = await exchanges.create(exchange(s.id, { returnLines: [{ saleItemId: itemId, qty: units(1), condition: 'GOOD' }], settlement: 'REFUND_REQUESTED' }), staff);
    await expect(exchanges.voidExchange(asked.id, { reason: 'Mistake' }, admin)).rejects.toMatchObject({ message: expect.stringMatching(/waiting for a decision/) });

    const broken = await exchanges.create(
      exchange(s.id, { returnLines: [{ saleItemId: itemId, qty: units(1), condition: 'FAULTY', damageType: 'BROKEN' }], settlement: 'CUSTOMER_CREDIT' }),
      staff,
    );
    const damage = await Damage.findOne({ exchange: broken.id }).lean();
    await damages.writeOff(String(damage?._id), { reason: 'Beyond repair' }, admin);
    await expect(exchanges.voidExchange(broken.id, { reason: 'Mistake' }, admin)).rejects.toMatchObject({ message: expect.stringMatching(/already been dealt with/) });
    expect(await stock.findDrift()).toEqual([]);
  });
});
