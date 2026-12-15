import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { z } from 'zod';
import { documentTotals } from '@shared/calc';
import { CASH_PAYMENT_METHODS, PRICE_TIERS, type PriceTier } from '@shared/enums';
import type { CreateSaleFormInput } from '@shared/schemas/sales';
import { fromMilli, fromPaisa, toMilli, toPaisa, toRate } from '@shared/units';

/**
 * The POS cart (app-flow.md §4.3). It lives in sessionStorage so a refresh or a lapsed session
 * doesn't lose a half-rung sale. Amounts stay as typed (decimal strings) until the sale is sent.
 */
const lineSchema = z.object({
  product: z.object({ id: z.string(), code: z.string(), name: z.string(), unit: z.object({ shortName: z.string(), allowDecimals: z.boolean() }) }),
  /** The tier price (decimal string). */
  listPrice: z.string(),
  /** Saleable stock when added; refreshed by an INSUFFICIENT_STOCK answer. */
  stockQty: z.string(),
  qty: z.string(),
  unitPrice: z.string(),
  discount: z.string(),
});
export type CartLine = z.infer<typeof lineSchema>;

const paymentSchema = z.object({ id: z.string(), method: z.enum(CASH_PAYMENT_METHODS), amount: z.string(), reference: z.string() });
export type CartPayment = z.infer<typeof paymentSchema>;

const customerSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  tier: z.enum(PRICE_TIERS),
  /** Decimal strings from the customer list; null = no limit. */
  creditLimit: z.string().nullable(),
  balance: z.string(),
});
export type CartCustomer = z.infer<typeof customerSchema>;

const cartSchema = z.object({
  customer: customerSchema.nullable(),
  walkIn: z.object({ name: z.string(), phone: z.string() }),
  lines: z.array(lineSchema),
  discount: z.string(),
  /** null = the default VAT rate from settings. */
  vatRate: z.string().nullable(),
  extraCharges: z.string(),
  payments: z.array(paymentSchema),
  note: z.string(),
  /** Idempotency-Key of this sale; kept until it is saved, so a retry can't sell twice. */
  requestKey: z.string(),
});
export type Cart = z.infer<typeof cartSchema>;

export const newPayment = (method: CartPayment['method'] = 'CASH', amount = ''): CartPayment => ({ id: crypto.randomUUID(), method, amount, reference: '' });

export function emptyCart(): Cart {
  return {
    customer: null,
    walkIn: { name: '', phone: '' },
    lines: [],
    discount: '0',
    vatRate: null,
    extraCharges: '0',
    payments: [newPayment()],
    note: '',
    requestKey: crypto.randomUUID(),
  };
}

export const tierOf = (cart: Pick<Cart, 'customer'>): PriceTier => cart.customer?.tier ?? 'SHOP';

/** A typed amount as an integer, or 0 while it isn't a number yet (live totals only). */
function num(convert: (v: string) => number, value: string): number {
  try {
    return value.trim() ? convert(value.trim()) : 0;
  } catch {
    return 0;
  }
}

export interface CartTotals {
  lineTotals: number[];
  subtotal: number;
  vat: number;
  total: number;
  /** What the customer handed over, all methods. */
  tendered: number;
  /** Cash given back: tendered over the total, taken from the cash rows. */
  change: number;
  /** Kept for the sale (tendered − change). */
  paid: number;
  due: number;
  /** Set when the numbers don't add up yet; the sale can't be completed. */
  problem: string | null;
}

/** Live totals with the shared calculator (the server recalculates on save). Money in paisa. */
export function cartTotals(cart: Cart, vatRate: string): CartTotals {
  const lines = cart.lines.map((l) => ({ qty: Math.max(0, num(toMilli, l.qty)), unitPrice: num(toPaisa, l.unitPrice), discount: num(toPaisa, l.discount) }));
  const tendered = cart.payments.reduce((sum, p) => sum + num(toPaisa, p.amount), 0);
  const cash = cart.payments.filter((p) => p.method === 'CASH').reduce((sum, p) => sum + num(toPaisa, p.amount), 0);
  const empty = { lineTotals: lines.map(() => 0), subtotal: 0, vat: 0, total: 0, tendered, change: 0, paid: 0, due: 0 };
  let t: ReturnType<typeof documentTotals>;
  try {
    t = documentTotals({ lines, discount: num(toPaisa, cart.discount), vatRate: num(toRate, vatRate), extraCharges: num(toPaisa, cart.extraCharges) });
  } catch {
    return { ...empty, problem: 'A discount is more than what it comes off' };
  }
  const over = Math.max(0, tendered - t.total);
  const base = { lineTotals: t.lineAmounts, subtotal: t.subtotal, vat: t.vat, total: t.total, tendered };
  if (over > cash) return { ...base, change: 0, paid: tendered, due: 0, problem: 'Only cash can be more than the total (to give change)' };
  const paid = tendered - over;
  return { ...base, change: over, paid, due: t.total - paid, problem: null };
}

/** The request body: cash rows give up the change (last row first); empty rows are dropped. */
export function toSaleInput(cart: Cart, vatRate: string, date: string, confirmOverLimit: boolean): CreateSaleFormInput {
  let change = cartTotals(cart, vatRate).change;
  const payments = [...cart.payments]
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
    .map((p) => ({ method: p.method, amount: fromPaisa(p.amount), reference: p.reference.trim() || null }));
  return {
    date,
    customerId: cart.customer?.id ?? null,
    walkIn: cart.customer ? null : { name: cart.walkIn.name.trim() || null, phone: cart.walkIn.phone.trim() || null },
    items: cart.lines.map((l) => ({ productId: l.product.id, qty: l.qty.trim(), unitPrice: l.unitPrice.trim(), discount: l.discount.trim() || '0' })),
    discount: cart.discount.trim() || '0',
    vatRate,
    extraCharges: cart.extraCharges.trim() || '0',
    payments,
    note: cart.note.trim() || null,
    confirmOverLimit,
  };
}

/** The price was changed from the tier price (shows the "Overridden" chip). */
export function isOverridden(line: CartLine): boolean {
  return num(toPaisa, line.unitPrice) !== num(toPaisa, line.listPrice);
}

/** One more of a line (a second scan of the same product), shown without trailing zeros. */
export function plusOne(qty: string): string {
  const next = fromMilli(num(toMilli, qty) + 1000);
  return next.replace(/0+$/, '').replace(/\.$/, '');
}

/** True when the line asks for more than the stock seen for it. */
export function shortOfStock(line: CartLine): boolean {
  return num(toMilli, line.qty) > num(toMilli, line.stockQty);
}

/** Distributor past their credit limit with this sale's due (a warning; app-flow.md §4.3). */
export function overLimit(cart: Cart, due: number): boolean {
  const c = cart.customer;
  if (!c?.creditLimit || due === 0) return false;
  return num(toPaisa, c.balance) + due > num(toPaisa, c.creditLimit);
}

const STORAGE_KEY = 'pos-cart';

function load(): Cart {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? cartSchema.safeParse(JSON.parse(raw)) : null;
    return parsed?.success ? parsed.data : emptyCart();
  } catch {
    return emptyCart();
  }
}

/** The cart, kept in sessionStorage on every change. */
export function useCart(): [Cart, Dispatch<SetStateAction<Cart>>] {
  const [cart, setCart] = useState<Cart>(load);
  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
  }, [cart]);
  return [cart, setCart];
}
