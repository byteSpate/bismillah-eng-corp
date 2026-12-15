import { describe, expect, it } from 'vitest';
import { todayBizDate } from '@shared/dates';
import type { CreateSaleInput } from '@shared/schemas/sales';
import { withTx } from '../src/lib/db';
import { Category } from '../src/modules/categories/category.model';
import { Customer } from '../src/modules/customers/customer.model';
import * as ledger from '../src/modules/ledger/ledger.service';
import { LedgerEntry } from '../src/modules/ledger/ledger-entry.model';
import { Payment } from '../src/modules/payments/payment.model';
import { Product } from '../src/modules/products/product.model';
import { Sale } from '../src/modules/sales/sale.model';
import * as sales from '../src/modules/sales/sales.service';
import { StockMovement } from '../src/modules/stock/stock-movement.model';
import * as stock from '../src/modules/stock/stock.service';
import { Unit } from '../src/modules/units/unit.model';
import { createUser, useTestDb } from './helpers';

useTestDb();

const paisa = (n: number) => Math.round(n * 100); // ৳n as Money
const units = (n: number) => Math.round(n * 1000);
const cost = (n: number) => Math.round(n * 10_000); // ৳n as Cost
const TODAY = todayBizDate();

/** A product with `qty` in stock at `unitCost` taka; shop price `shop`, wholesale `wholesale`. */
async function product(code: string, opts: { qty?: number; unitCost?: number; shop?: number; wholesale?: number; decimals?: boolean; active?: boolean } = {}) {
  const category = await Category.create({ name: `Cat ${code}` });
  const unit = await Unit.create({ name: `Unit ${code}`, shortName: opts.decimals ? `m-${code}` : `pc-${code}`, allowDecimals: opts.decimals ?? false });
  const p = await Product.create({
    code,
    name: `Product ${code}`,
    nameLower: `product ${code.toLowerCase()}`,
    category: category._id,
    unit: unit._id,
    buyPrice: 0,
    shopPrice: paisa(opts.shop ?? 100),
    wholesalePrice: paisa(opts.wholesale ?? 90),
    isActive: opts.active ?? true,
  });
  if (opts.qty) {
    const qty = units(opts.qty);
    await withTx((session) =>
      stock.stockIn([{ product: p._id, qty, unitCost: cost(opts.unitCost ?? 60) }], { type: 'OPENING', ref: { type: 'OPENING', id: p._id, no: 'OPENING' }, date: '2026-12-01' }, session),
    );
  }
  return String(p._id);
}
async function customer(code: string, type: 'RETAIL' | 'DISTRIBUTOR' = 'RETAIL', creditLimit: number | null = null) {
  const c = await Customer.create({ code, name: `Customer ${code}`, nameLower: `customer ${code.toLowerCase()}`, type, phone: `0181${code.replace(/\D/g, '').padStart(7, '0')}`, creditLimit });
  return String(c._id);
}
async function actorOf(role: 'ADMIN' | 'MANAGER' | 'SHOWROOM_STAFF') {
  const u = await createUser(role);
  return { id: u.id, role: u.role };
}
function sale(over: Partial<CreateSaleInput> & Pick<CreateSaleInput, 'items'>): CreateSaleInput {
  return {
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
  };
}
const line = (productId: string, qty: number, unitPrice: number, discount = 0) => ({ productId, qty: units(qty), unitPrice: paisa(unitPrice), discount: paisa(discount) });
const cash = (amount: number) => [{ method: 'CASH' as const, amount: paisa(amount), reference: null }];
const stockOf = async (id: string) => (await Product.findById(id, { stockQty: 1 }).lean())?.stockQty;
const balanceOf = async (id: string) => (await Customer.findById(id, { balance: 1 }).lean())?.balance;

describe('Sales (FR-A4-01…05)', () => {
  it('FR-A4-01 / FR-A4-02 / FR-A4-04 / FR-A4-05: a part-paid sale takes stock out at cost, posts the ledger and writes a receipt per method', async () => {
    const actor = await actorOf('MANAGER');
    const lamp = await product('LAMP', { qty: 10, unitCost: 60, shop: 100, wholesale: 90 });
    const cable = await product('CABLE', { qty: 50, unitCost: 20, shop: 28, decimals: true });
    const c = await customer('CUS-000001');

    const v = await sales.create(
      sale({
        customerId: c,
        items: [line(lamp, 2, 95, 10), line(cable, 12.5, 28)], // lamp overridden 100 → 95
        discount: paisa(30),
        vatRate: 1500,
        extraCharges: paisa(50),
        payments: [
          { method: 'CASH', amount: paisa(300), reference: null },
          { method: 'BKASH', amount: paisa(200), reference: 'TX-1' },
        ],
      }),
      actor,
    );
    // subtotal = (190 − 10) + 350 = 530; taxable 500; VAT 75; total 500 + 75 + 50 = 625
    expect(v).toMatchObject({ saleNo: `SAL-${TODAY.slice(0, 4)}-000001`, priceTier: 'SHOP', subtotal: '530.00', vatAmount: '75.00', total: '625.00', paidAmount: '500.00', due: '125.00', paymentStatus: 'PARTIAL' });
    expect(v.items.map((i) => [i.listPrice, i.unitPrice, i.priceOverridden, i.lineTotal])).toEqual([
      ['100.00', '95.00', true, '180.00'],
      ['28.00', '28.00', false, '350.00'],
    ]);
    expect(v.costTotal).toBe('370.00'); // 2 × 60 + 12.5 × 20
    expect(v.payments.map((p) => [p.method, p.amount, p.reference])).toEqual([
      ['CASH', '300.00', null],
      ['BKASH', '200.00', 'TX-1'],
    ]);
    expect(v.payments.every((p) => p.paymentNo.startsWith('MR-'))).toBe(true);
    expect(await stockOf(lamp)).toBe(units(8));
    expect(await stockOf(cable)).toBe(units(37.5));
    expect(await StockMovement.findOne({ type: 'SALE_OUT', product: lamp }).lean()).toMatchObject({ qty: -units(2), unitCost: cost(60), ref: { type: 'SALE', no: v.saleNo } });
    expect(await balanceOf(c)).toBe(paisa(125));
    expect(await ledger.balanceFromLedger('CUSTOMER', c)).toBe(paisa(125));

    // A distributor is priced from the wholesale price.
    const d = await customer('CUS-000002', 'DISTRIBUTOR');
    const w = await sales.create(sale({ customerId: d, items: [line(lamp, 1, 90)] }), actor);
    expect(w).toMatchObject({ priceTier: 'WHOLESALE', total: '90.00', paymentStatus: 'DUE' });
    expect(w.items[0]).toMatchObject({ listPrice: '90.00', priceOverridden: false });

    // A walk-in pays in full; no ledger entry, the receipt has no party.
    const walk = await sales.create(sale({ walkIn: { name: 'Rahim', phone: '01711000000' }, items: [line(lamp, 1, 100)], payments: cash(100) }), actor);
    expect(walk).toMatchObject({ customer: null, walkIn: { name: 'Rahim', phone: '01711000000' }, paymentStatus: 'PAID' });
    expect(await Payment.findById(walk.payments[0]?.id).lean()).toMatchObject({ direction: 'IN', party: null });
    expect(await LedgerEntry.countDocuments({ 'ref.id': walk.id })).toBe(0);
  });

  it('refuses walk-in dues, bad lines, VAT outside settings, staff below-cost prices and overpayment, saving nothing', async () => {
    const staff = await actorOf('SHOWROOM_STAFF');
    const lamp = await product('LAMP', { qty: 5, unitCost: 60 });
    const off = await product('OFF', { qty: 5, active: false });

    await expect(sales.create(sale({ items: [line(lamp, 1, 100)] }), staff)).rejects.toMatchObject({ code: 'BUSINESS_RULE', message: 'Walk-in sales must be paid in full. Select or add a customer.' });
    await expect(sales.create(sale({ items: [line(off, 1, 100)], payments: cash(100) }), staff)).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'items.0.productId' }] });
    await expect(sales.create(sale({ items: [line(lamp, 1.5, 100)], payments: cash(150) }), staff)).rejects.toMatchObject({ code: 'VALIDATION_FAILED', details: [{ path: 'items.0.qty' }] });
    await expect(sales.create(sale({ vatRate: 1200, items: [line(lamp, 1, 100)], payments: cash(112) }), staff)).rejects.toMatchObject({ details: [{ path: 'vatRate' }] });
    await expect(sales.create(sale({ items: [line(lamp, 1, 59)], payments: cash(59) }), staff)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'items.0.unitPrice', message: 'That is below cost. Ask a Manager to change the price.' }],
    });
    await expect(sales.create(sale({ items: [line(lamp, 1, 100)], payments: cash(101) }), staff)).rejects.toMatchObject({ code: 'OVER_PAYMENT' });
    expect(await Sale.countDocuments()).toBe(0);
    expect(await Payment.countDocuments()).toBe(0);

    // A Manager may sell below cost.
    const mgr = await actorOf('MANAGER');
    await expect(sales.create(sale({ items: [line(lamp, 1, 59)], payments: cash(59) }), mgr)).resolves.toMatchObject({ total: '59.00' });

    // Not enough stock: the error points at the cart line and nothing is saved.
    const few = await product('FEW', { qty: 2 });
    const err = await sales.create(sale({ items: [line(lamp, 1, 100), line(few, 3, 100)], payments: cash(400) }), mgr).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'INSUFFICIENT_STOCK', details: [{ path: 'items.1.qty', available: '2.000' }] });
    expect(await Sale.countDocuments()).toBe(1);
    expect(await stockOf(lamp)).toBe(units(4));
  });

  it('holds a credit limit: Staff are refused, Manager/Admin must confirm', async () => {
    const lamp = await product('LAMP', { qty: 10, unitCost: 60 });
    const d = await customer('CUS-000001', 'DISTRIBUTOR', paisa(150));
    const input = sale({ customerId: d, items: [line(lamp, 2, 90)] }); // 180 due > 150
    await expect(sales.create(input, await actorOf('SHOWROOM_STAFF'))).rejects.toMatchObject({ code: 'BUSINESS_RULE', message: expect.stringContaining('Ask a Manager') });
    const mgr = await actorOf('MANAGER');
    await expect(sales.create(input, mgr)).rejects.toMatchObject({ code: 'BUSINESS_RULE', details: [{ path: 'confirmOverLimit' }] });
    await expect(sales.create({ ...input, confirmOverLimit: true }, mgr)).resolves.toMatchObject({ due: '180.00' });
    // Paid in full: no limit check.
    await expect(sales.create(sale({ customerId: d, items: [line(lamp, 1, 90)], payments: cash(90) }), mgr)).resolves.toMatchObject({ paymentStatus: 'PAID' });
  });

  it('NFR-9 / FR-A4-03: two counters selling the last unit at once: exactly one succeeds', async () => {
    const last = await product('LAST', { qty: 1, unitCost: 60 });
    const [a, b] = [await actorOf('SHOWROOM_STAFF'), await actorOf('SHOWROOM_STAFF')];
    const results = await Promise.allSettled([
      sales.create(sale({ items: [line(last, 1, 100)], payments: cash(100) }), a),
      sales.create(sale({ items: [line(last, 1, 100)], payments: cash(100) }), b),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const failed = results.find((r) => r.status === 'rejected');
    expect(failed?.status === 'rejected' ? failed.reason : null).toMatchObject({ code: 'INSUFFICIENT_STOCK', details: [{ path: 'items.0.qty', available: '0.000' }] });
    expect(await stockOf(last)).toBe(0);
    expect(await Sale.countDocuments()).toBe(1);
    expect(await Payment.countDocuments()).toBe(1);
    expect(await stock.findDrift()).toEqual([]);
  });

  it('void returns the stock, takes the sale off the ledger and voids its receipts; staff see today only and no cost', async () => {
    const admin = await actorOf('ADMIN');
    const staff = await actorOf('SHOWROOM_STAFF');
    const lamp = await product('LAMP', { qty: 10, unitCost: 60 });
    const c = await customer('CUS-000001');
    const v = await sales.create(
      sale({ customerId: c, items: [line(lamp, 3, 100)], payments: [...cash(100), { method: 'NAGAD', amount: paisa(50), reference: null }] }),
      staff,
    );
    expect(v.costTotal).toBeNull();
    expect(await sales.todaySummary()).toMatchObject({ count: 1, total: '300.00', cash: '100.00', mobile: '50.00', bank: '0.00', due: '150.00' });

    const voided = await sales.voidSale(v.id, { reason: 'Customer changed mind' }, admin);
    expect(voided).toMatchObject({ status: 'VOIDED', void: { reason: 'Customer changed mind' } });
    expect(voided.payments.map((p) => p.status)).toEqual(['VOIDED', 'VOIDED']);
    expect(await stockOf(lamp)).toBe(units(10));
    expect(await balanceOf(c)).toBe(0);
    expect(await ledger.balanceFromLedger('CUSTOMER', c)).toBe(0);
    expect(await sales.todaySummary()).toMatchObject({ count: 0, total: '0.00', cash: '0.00', mobile: '0.00' });
    expect(await stock.findDrift()).toEqual([]);
    await expect(sales.voidSale(v.id, { reason: 'Again' }, admin)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });

    // An older sale: staff don't see it; others do.
    const older = await sales.create(sale({ date: '2025-12-31', customerId: c, items: [line(lamp, 1, 100)], payments: cash(100) }), admin);
    expect((await sales.list({ page: 1, limit: 25 }, staff)).rows.map((r) => r.saleNo)).toEqual([v.saleNo]);
    expect((await sales.list({ page: 1, limit: 25 }, admin)).total).toBe(2);
    await expect(sales.get(older.id, staff)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await sales.list({ page: 1, limit: 25, q: '0181' }, admin)).total).toBe(2); // by the customer's phone
    expect((await sales.list({ page: 1, limit: 25, q: 'SAL-2025' }, admin)).rows.map((r) => r.id)).toEqual([older.id]);
  });
});
