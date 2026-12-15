import { describe, expect, it } from 'vitest';
import type { ReturnableSale } from '@shared/schemas/exchanges';
import { newPayment } from '../sales/cart';
import { draftTotals, returnRows, settlementOf, toExchangeInput, type IssueRow } from './exchange-draft';

const sale: ReturnableSale = {
  id: 's1',
  saleNo: 'SAL-2026-00001',
  date: '2026-12-13',
  customer: null,
  walkIn: { name: null, phone: null },
  priceTier: 'SHOP',
  vatRate: '15.00',
  total: '100.00',
  lines: [
    {
      saleItemId: 'i1',
      product: { id: 'p1', code: 'B-1', name: 'Bulb', unit: { shortName: 'pc', allowDecimals: false } },
      qty: '3.000',
      unitPrice: '30.00',
      returnedQty: '1.000',
      returnable: '2.000',
      net: '100.00',
    },
  ],
};
const lamp = (qty: string, unitPrice: string): IssueRow => ({
  product: { id: 'p2', code: 'L-1', name: 'Lamp', unit: { shortName: 'pc', allowDecimals: false } },
  listPrice: unitPrice,
  stockQty: '9',
  qty,
  unitPrice,
});

describe('FR-A5-03 exchange draft', () => {
  it('values a part return on the running total and charges the replacement VAT at the sale rate', () => {
    const rows = returnRows(sale).map((r) => ({ ...r, qty: '1' }));
    // 1 already back (33.33), the next is 33.34; a ৳20 lamp + 15% = ৳23: owed 10.34.
    const t = draftTotals(rows, [lamp('1', '20')], sale.vatRate, []);
    expect(t).toMatchObject({ returnTotal: 3_334, issueTotal: 2_300, difference: -1_034, problem: null });
    expect(settlementOf(t.difference, false)).toBe('CUSTOMER_CREDIT');
    expect(settlementOf(t.difference, true)).toBe('REFUND_REQUESTED');
  });

  it('refuses more than can come back, and gives change from cash only', () => {
    const over = returnRows(sale).map((r) => ({ ...r, qty: '3' }));
    expect(draftTotals(over, [], sale.vatRate, []).problem).toBe('Only 2.000 of B-1 can come back');

    const rows = returnRows(sale).map((r) => ({ ...r, qty: '1' }));
    const pays = [newPayment('CASH', '100')];
    const t = draftTotals(rows, [lamp('2', '50')], sale.vatRate, pays);
    // 2 × 50 = 100 + 15 = 115 − 33.34 = 81.66 to pay; 100 cash gives 18.34 change.
    expect(t).toMatchObject({ difference: 8_166, change: 1_834, paid: 8_166, due: 0 });
    const input = toExchangeInput({
      saleId: sale.id,
      date: '2026-12-13',
      returns: rows,
      issues: [lamp('2', '50')],
      vatRate: sale.vatRate,
      payments: pays,
      refund: false,
      newCustomer: null,
      reason: '',
      confirmOverLimit: false,
    });
    expect(input).toMatchObject({
      settlement: 'CUSTOMER_PAYS',
      payments: [{ method: 'CASH', amount: '81.66', reference: null }],
      returnLines: [{ saleItemId: 'i1', qty: '1', condition: 'GOOD', damageType: null }],
      reason: null,
    });
  });
});
