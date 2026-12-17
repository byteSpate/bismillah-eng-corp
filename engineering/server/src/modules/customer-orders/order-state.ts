import type { OrderState } from '@shared/enums';
import type { CustomerOrderLine } from './customer-order.model';

type StateLine = Pick<CustomerOrderLine, 'lineType' | 'qty' | 'deliveredQty' | 'invoicedQty'>;

/**
 * FR-B1-07: Received → Partly delivered → Delivered → Invoiced → Paid, from the data.
 * Delivery counts GOODS lines only (services are never delivered). Invoiced: every line fully
 * invoiced. Paid: invoiced and every active invoice settled (`settled`, known once payments exist).
 */
export function orderState(lines: readonly StateLine[], settled = false): OrderState {
  const invoiced = lines.length > 0 && lines.every((l) => l.invoicedQty >= l.qty);
  if (invoiced) return settled ? 'PAID' : 'INVOICED';
  const goods = lines.filter((l) => l.lineType === 'GOODS');
  if (goods.length > 0 && goods.every((l) => l.deliveredQty >= l.qty)) return 'DELIVERED';
  if (goods.some((l) => l.deliveredQty > 0)) return 'PARTLY_DELIVERED';
  return 'RECEIVED';
}

/** Anything delivered or invoiced freezes the order except its note (app-flow.md §5.1). */
export function isEditable(lines: readonly StateLine[]): boolean {
  return lines.every((l) => l.deliveredQty === 0 && l.invoicedQty === 0);
}
