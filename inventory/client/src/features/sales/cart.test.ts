import { describe, expect, it } from 'vitest';
import { cartTotals, emptyCart, newPayment, overLimit, shortOfStock, toSaleInput, type Cart, type CartLine } from './cart';

const line = (qty: string, unitPrice: string, discount = '0', stockQty = '100'): CartLine => ({
  product: { id: `p-${qty}-${unitPrice}`, code: 'X', name: 'X', unit: { shortName: 'pc', allowDecimals: false } },
  listPrice: unitPrice,
  stockQty,
  qty,
  unitPrice,
  discount,
});
const cart = (over: Partial<Cart>): Cart => ({ ...emptyCart(), ...over });

describe('POS cart', () => {
  it('totals with the shared calculator: line discount, discount, VAT, extra charges', () => {
    const c = cart({ lines: [line('2', '100', '10'), line('1', '50')], discount: '40', extraCharges: '20', payments: [] });
    // 190 + 50 = 240; − 40 = 200; VAT 15% = 30; + 20 = 250
    expect(cartTotals(c, '15')).toMatchObject({ subtotal: 24_000, vat: 3_000, total: 25_000, paid: 0, due: 25_000, change: 0, problem: null });
  });

  it('gives change from cash only, and sends just what is kept', () => {
    const c = cart({ lines: [line('1', '230')], payments: [{ ...newPayment('BKASH', '100'), reference: 'TX1' }, newPayment('CASH', '200')] });
    expect(cartTotals(c, '0')).toMatchObject({ total: 23_000, tendered: 30_000, change: 7_000, paid: 23_000, due: 0, problem: null });
    expect(toSaleInput(c, '0', '2026-12-13', false).payments).toEqual([
      { method: 'BKASH', amount: '100.00', reference: 'TX1' },
      { method: 'CASH', amount: '130.00', reference: null },
    ]);
    const noCash = cart({ lines: [line('1', '230')], payments: [newPayment('BKASH', '300')] });
    expect(cartTotals(noCash, '0').problem).toBe('Only cash can be more than the total (to give change)');
  });

  it('builds a walk-in request, dropping empty payment rows', () => {
    const c = cart({ lines: [line('3', '10')], walkIn: { name: ' Rahim ', phone: '' }, payments: [newPayment('CASH', '30'), newPayment('NAGAD', '')] });
    expect(toSaleInput(c, '7.5', '2026-12-13', false)).toMatchObject({
      customerId: null,
      walkIn: { name: 'Rahim', phone: null },
      items: [{ qty: '3', unitPrice: '10', discount: '0' }],
      vatRate: '7.5',
      payments: [{ method: 'CASH', amount: '30.00' }],
      note: null,
    });
  });

  it('flags a discount bigger than its line, short stock and a credit limit passed', () => {
    expect(cartTotals(cart({ lines: [line('1', '10', '11')] }), '0').problem).toBe('A discount is more than what it comes off');
    expect(shortOfStock(line('6', '1', '0', '5'))).toBe(true);
    expect(shortOfStock(line('5', '1', '0', '5'))).toBe(false);
    const customer = { id: 'c', code: 'CUS-1', name: 'D', phone: null, tier: 'WHOLESALE' as const, creditLimit: '1000.00', balance: '900.00' };
    expect(overLimit(cart({ customer }), 10_000)).toBe(false); // 900 + 100 = limit
    expect(overLimit(cart({ customer }), 10_001)).toBe(true);
    expect(overLimit(cart({ customer: { ...customer, creditLimit: null } }), 1_000_000)).toBe(false);
  });
});
