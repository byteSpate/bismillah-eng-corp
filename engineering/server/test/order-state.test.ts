import { describe, expect, it } from 'vitest';
import { isEditable, orderState } from '../src/modules/customer-orders/order-state';

const goods = (qty: number, deliveredQty = 0, invoicedQty = 0) => ({ lineType: 'GOODS' as const, qty, deliveredQty, invoicedQty });
const service = (qty: number, invoicedQty = 0) => ({ lineType: 'SERVICE' as const, qty, deliveredQty: 0, invoicedQty });

describe('FR-B1-07 order state is derived from the data', () => {
  it('moves Received → Partly delivered → Delivered → Invoiced → Paid', () => {
    expect(orderState([goods(10), service(1)])).toBe('RECEIVED');
    expect(orderState([goods(10, 4), service(1)])).toBe('PARTLY_DELIVERED');
    expect(orderState([goods(10, 10), goods(5)])).toBe('PARTLY_DELIVERED');
    expect(orderState([goods(10, 10), service(1)])).toBe('DELIVERED'); // services are never delivered
    expect(orderState([goods(10, 10, 10), service(1)])).toBe('DELIVERED'); // the service isn't invoiced yet
    expect(orderState([goods(10, 10, 10), service(1, 1)])).toBe('INVOICED');
    expect(orderState([goods(10, 10, 10), service(1, 1)], true)).toBe('PAID');
    expect(orderState([service(1)])).toBe('RECEIVED');
    expect(orderState([service(1, 1)])).toBe('INVOICED');
  });

  it('an order is editable only while nothing is delivered or invoiced', () => {
    expect(isEditable([goods(10), service(1)])).toBe(true);
    expect(isEditable([goods(10, 1)])).toBe(false);
    expect(isEditable([service(1, 1)])).toBe(false);
  });
});
