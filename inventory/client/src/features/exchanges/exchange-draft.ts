import { exchangeTotals, returnValue } from '@shared/calc';
import type { DamageType, ExchangeSettlement, ReturnCondition } from '@shared/enums';
import type { CreateExchangeFormInput, ReturnableSale } from '@shared/schemas/exchanges';
import { fromMilli, fromPaisa, toMilli, toPaisa, toRate } from '@shared/units';
import type { CartPayment } from '../sales/cart';

/**
 * The exchange being keyed in (app-flow.md §4.5). Amounts stay as typed until it is sent; the
 * live difference uses the shared calculator, so it matches what the server saves.
 */
export interface ReturnRow {
  saleItemId: string;
  product: ReturnableSale['lines'][number]['product'];
  /** Milli-units sold, already back, and still returnable. */
  sold: number;
  returned: number;
  returnable: number;
  /** What the whole line was paid at, paisa. */
  net: number;
  qty: string;
  condition: ReturnCondition;
  damageType: DamageType;
}
export interface IssueRow {
  product: { id: string; code: string; name: string; unit: { shortName: string; allowDecimals: boolean } };
  listPrice: string;
  stockQty: string;
  qty: string;
  unitPrice: string;
}

/** A typed amount as an integer, or 0 while it isn't a number yet (live totals only). */
function num(convert: (v: string) => number, value: string): number {
  try {
    return value.trim() ? convert(value.trim()) : 0;
  } catch {
    return 0;
  }
}

export function returnRows(sale: ReturnableSale): ReturnRow[] {
  return sale.lines.map((l) => ({
    saleItemId: l.saleItemId,
    product: l.product,
    sold: toMilli(l.qty),
    returned: toMilli(l.returnedQty),
    returnable: toMilli(l.returnable),
    net: toPaisa(l.net),
    qty: '',
    condition: 'GOOD',
    damageType: 'DEFECTIVE',
  }));
}

export interface DraftTotals {
  /** Per return row; 0 for rows not coming back or over what can. */
  returnValues: number[];
  returnTotal: number;
  issueAmounts: number[];
  issueSubtotal: number;
  issueVat: number;
  issueTotal: number;
  difference: number;
  tendered: number;
  /** Cash given back when more than the difference is handed over. */
  change: number;
  paid: number;
  due: number;
  /** Set when the numbers don't add up yet; it can't be saved. */
  problem: string | null;
}

export function draftTotals(returns: readonly ReturnRow[], issues: readonly IssueRow[], vatRate: string, payments: readonly CartPayment[]): DraftTotals {
  const tooMany = returns.find((r) => num(toMilli, r.qty) > r.returnable);
  const returnValues = returns.map((r) => {
    const qty = num(toMilli, r.qty);
    return qty <= 0 || qty > r.returnable ? 0 : returnValue(r.net, r.sold, r.returned, qty);
  });
  const t = exchangeTotals({
    returnValues,
    issueLines: issues.map((l) => ({ qty: Math.max(0, num(toMilli, l.qty)), unitPrice: num(toPaisa, l.unitPrice) })),
    vatRate: num(toRate, vatRate),
  });
  const owed = Math.max(0, t.difference);
  const tendered = payments.reduce((s, p) => s + num(toPaisa, p.amount), 0);
  const cash = payments.filter((p) => p.method === 'CASH').reduce((s, p) => s + num(toPaisa, p.amount), 0);
  const over = Math.max(0, tendered - owed);
  const change = over > cash ? 0 : over;
  const problem = tooMany
    ? `Only ${fromMilli(tooMany.returnable)} of ${tooMany.product.code} can come back`
    : over > cash
      ? 'Only cash can be more than the difference (to give change)'
      : null;
  const paid = tendered - change;
  return { ...t, returnValues, tendered, change, paid, due: Math.max(0, owed - paid), problem };
}

/** The settlement the difference calls for; below 0 the counter picks credit or a refund request. */
export function settlementOf(difference: number, refund: boolean): ExchangeSettlement {
  if (difference > 0) return 'CUSTOMER_PAYS';
  if (difference < 0) return refund ? 'REFUND_REQUESTED' : 'CUSTOMER_CREDIT';
  return 'EVEN';
}

/** The request body: only rows coming back; cash rows give up the change (last row first). */
export function toExchangeInput(args: {
  saleId: string;
  date: string;
  returns: readonly ReturnRow[];
  issues: readonly IssueRow[];
  vatRate: string;
  payments: readonly CartPayment[];
  refund: boolean;
  newCustomer: { name: string; phone: string } | null;
  reason: string;
  confirmOverLimit: boolean;
}): CreateExchangeFormInput {
  const totals = draftTotals(args.returns, args.issues, args.vatRate, args.payments);
  const settlement = settlementOf(totals.difference, args.refund);
  let change = totals.change;
  const payments =
    settlement === 'CUSTOMER_PAYS'
      ? [...args.payments]
          .reverse()
          .map((p) => {
            const amount = num(toPaisa, p.amount);
            if (p.method !== 'CASH' || change === 0) return { ...p, amount };
            const kept = Math.max(0, amount - change);
            change -= amount - kept;
            return { ...p, amount: kept };
          })
          .reverse()
          .filter((p) => p.amount > 0)
          .map((p) => ({ method: p.method, amount: fromPaisa(p.amount), reference: p.reference.trim() || null }))
      : [];
  return {
    saleId: args.saleId,
    date: args.date,
    returnLines: args.returns
      .filter((r) => num(toMilli, r.qty) > 0)
      .map((r) => ({ saleItemId: r.saleItemId, qty: r.qty.trim(), condition: r.condition, damageType: r.condition === 'FAULTY' ? r.damageType : null })),
    issueLines: args.issues.map((l) => ({ productId: l.product.id, qty: l.qty.trim(), unitPrice: l.unitPrice.trim() })),
    settlement,
    payments,
    newCustomer: args.newCustomer ? { name: args.newCustomer.name.trim(), phone: args.newCustomer.phone.trim() } : null,
    reason: args.reason.trim() || null,
    confirmOverLimit: args.confirmOverLimit,
  };
}
