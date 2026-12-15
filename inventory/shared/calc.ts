/**
 * Money and stock math, in integers only (trd.md §5.3, ADR-0003).
 * Money = paisa, Qty = milli-units, Cost = paisa × 100, Rate = percent × 100.
 * Rounding: half-up (x.5 → x+1) at every step that divides.
 * Copied file: Inventory holds the original.
 */
import { COST_PER_PAISA, QTY_SCALE } from './units';

/** Divides two integers, rounding half-up. Uses BigInt so large products don't lose precision. */
export function divRoundHalfUp(numerator: bigint, denominator: bigint): number {
  if (denominator === 0n) throw new RangeError('division by zero');
  let num = numerator;
  let den = denominator;
  if (den < 0n) {
    num = -num;
    den = -den;
  }
  // floor((2·num + den) / (2·den)) is round-half-up for any sign of num.
  const twice = 2n * num + den;
  const q = twice / (2n * den);
  const floored = twice % (2n * den) !== 0n && twice < 0n ? q - 1n : q;
  const result = Number(floored);
  if (!Number.isSafeInteger(result)) throw new RangeError('result is too large');
  return result;
}

/** `amount` × `rate`% (rate is percent × 100, so 15% = 1500). */
export function percentOf(amount: number, rate: number): number {
  return divRoundHalfUp(BigInt(amount) * BigInt(rate), 10_000n);
}

/** qty (milli) × unit price (paisa) → paisa. */
export function lineValue(qty: number, unitPrice: number): number {
  return divRoundHalfUp(BigInt(qty) * BigInt(unitPrice), BigInt(QTY_SCALE));
}

/** qty (milli) × unit cost (paisa × 100) → paisa. */
export function costValue(qty: number, unitCost: number): number {
  return divRoundHalfUp(BigInt(qty) * BigInt(unitCost), BigInt(QTY_SCALE * COST_PER_PAISA));
}

export interface PricedLine {
  qty: number;
  unitPrice: number;
  discount: number;
}
export interface DocumentTotalsInput {
  lines: readonly PricedLine[];
  discount: number;
  vatRate: number;
  extraCharges: number;
}
export interface DocumentTotals {
  lineAmounts: number[];
  subtotal: number;
  taxable: number;
  vat: number;
  total: number;
}

/** Sale (and invoice) totals: subtotal → − discount → + VAT → + extra charges. */
export function documentTotals(input: DocumentTotalsInput): DocumentTotals {
  const lineAmounts = input.lines.map((l) => {
    const amount = lineValue(l.qty, l.unitPrice) - l.discount;
    if (amount < 0) throw new RangeError('a line discount is larger than the line value');
    return amount;
  });
  const subtotal = lineAmounts.reduce((sum, a) => sum + a, 0);
  if (input.discount > subtotal) throw new RangeError('the discount is larger than the subtotal');
  const taxable = subtotal - input.discount;
  const vat = percentOf(taxable, input.vatRate);
  return { lineAmounts, subtotal, taxable, vat, total: taxable + vat + input.extraCharges };
}

/**
 * Splits `amount` across `weights` in proportion, so the parts always sum to `amount`
 * (largest-remainder method; ties go to the earlier line).
 */
export function allocateProportionally(amount: number, weights: readonly number[]): number[] {
  const totalWeight = weights.reduce((s, w) => s + w, 0);
  if (weights.some((w) => w < 0)) throw new RangeError('weights must not be negative');
  if (totalWeight === 0) {
    if (amount === 0) return weights.map(() => 0);
    throw new RangeError('cannot allocate an amount over zero weights');
  }
  const sign = amount < 0 ? -1n : 1n;
  const abs = BigInt(Math.abs(amount));
  const total = BigInt(totalWeight);
  const exact = weights.map((w) => abs * BigInt(w));
  const parts = exact.map((e) => e / total);
  let left = abs - parts.reduce((s, p) => s + p, 0n);
  const order = exact
    .map((e, i) => ({ i, rem: e % total }))
    .sort((a, b) => (a.rem === b.rem ? a.i - b.i : a.rem > b.rem ? -1 : 1));
  for (const { i } of order) {
    if (left === 0n) break;
    parts[i] = (parts[i] ?? 0n) + 1n;
    left -= 1n;
  }
  return parts.map((p) => Number(p * sign));
}

export interface PurchaseLine {
  qty: number;
  unitCost: number; // paisa per unit, as typed on the purchase
  discount: number;
}
/**
 * Landed unit cost per line (Cost units): header discount and other charges are split across lines
 * in proportion to line value. VAT is not part of cost.
 */
export function landedUnitCosts(
  lines: readonly PurchaseLine[],
  headerDiscount: number,
  otherCharges: number,
): number[] {
  const values = lines.map((l) => {
    const v = lineValue(l.qty, l.unitCost) - l.discount;
    if (v < 0) throw new RangeError('a line discount is larger than the line value');
    return v;
  });
  const shares = allocateProportionally(otherCharges - headerDiscount, values);
  return lines.map((l, i) => {
    if (l.qty <= 0) throw new RangeError('quantity must be positive');
    const landed = (values[i] ?? 0) + (shares[i] ?? 0);
    if (landed < 0) throw new RangeError('the header discount is larger than the line value');
    return divRoundHalfUp(BigInt(landed) * BigInt(COST_PER_PAISA * QTY_SCALE), BigInt(l.qty));
  });
}

export interface PurchaseTotalsInput {
  lines: readonly PurchaseLine[];
  discount: number;
  vatAmount: number;
  otherCharges: number;
}
export interface PurchaseTotals {
  lineTotals: number[];
  subtotal: number;
  total: number;
  /** Cost units per line (landedUnitCosts). */
  landedUnitCosts: number[];
}
/**
 * Purchase totals (FR-A3-02): line = qty × unit cost − line discount; total = subtotal − discount
 * + VAT + other charges. The landed cost spreads the discount and charges, never the VAT.
 */
export function purchaseTotals(input: PurchaseTotalsInput): PurchaseTotals {
  const lineTotals = input.lines.map((l) => {
    const v = lineValue(l.qty, l.unitCost) - l.discount;
    if (v < 0) throw new RangeError('a line discount is larger than the line value');
    return v;
  });
  const subtotal = lineTotals.reduce((s, v) => s + v, 0);
  if (input.discount > subtotal) throw new RangeError('the discount is larger than the subtotal');
  return {
    lineTotals,
    subtotal,
    total: subtotal - input.discount + input.vatAmount + input.otherCharges,
    landedUnitCosts: landedUnitCosts(input.lines, input.discount, input.otherCharges),
  };
}

/** Moving weighted average cost after a stock IN (all Cost units, qty in milli). */
export function movingAverageCost(
  currentQty: number,
  currentAvg: number,
  inQty: number,
  inCost: number,
): number {
  if (inQty <= 0) throw new RangeError('incoming quantity must be positive');
  const baseQty = Math.max(currentQty, 0);
  return divRoundHalfUp(
    BigInt(baseQty) * BigInt(currentAvg) + BigInt(inQty) * BigInt(inCost),
    BigInt(baseQty + inQty),
  );
}

/** Exchange difference: positive → the customer pays; negative → credit or refund request. */
export function exchangeDifference(newItemsTotal: number, returnedItemsTotal: number): number {
  return newItemsTotal - returnedItemsTotal;
}

/**
 * What each sale line was paid at (owner's choice 2026-12-13): its line total, less its share of
 * the invoice discount, plus its share of the VAT. Extra charges (delivery) are not given back.
 */
export function saleLineNets(lineTotals: readonly number[], discount: number, vatAmount: number): number[] {
  const discounts = allocateProportionally(discount, lineTotals);
  const taxable = lineTotals.map((t, i) => t - (discounts[i] ?? 0));
  const vats = allocateProportionally(vatAmount, taxable);
  return taxable.map((t, i) => t + (vats[i] ?? 0));
}

/**
 * The value of returning `qty` of a line sold as `soldQty` for `net`, when `returned` has already
 * come back. Rounded on the running total, so returning all of it, in any steps, gives exactly `net`.
 */
export function returnValue(net: number, soldQty: number, returned: number, qty: number): number {
  if (soldQty <= 0 || returned < 0 || qty < 0 || returned + qty > soldQty) throw new RangeError('more is returned than was sold');
  const upTo = (q: number): number => divRoundHalfUp(BigInt(net) * BigInt(q), BigInt(soldQty));
  return upTo(returned + qty) - upTo(returned);
}

export interface ExchangeTotalsInput {
  /** returnValue() of each returned line. */
  returnValues: readonly number[];
  issueLines: readonly { qty: number; unitPrice: number }[];
  /** The original sale's VAT rate, charged on the replacements (owner's choice 2026-12-13). */
  vatRate: number;
}
export interface ExchangeTotals {
  returnTotal: number;
  issueAmounts: number[];
  issueSubtotal: number;
  issueVat: number;
  issueTotal: number;
  /** issueTotal − returnTotal. */
  difference: number;
}
export function exchangeTotals(input: ExchangeTotalsInput): ExchangeTotals {
  const returnTotal = input.returnValues.reduce((s, v) => s + v, 0);
  const issueAmounts = input.issueLines.map((l) => lineValue(l.qty, l.unitPrice));
  const issueSubtotal = issueAmounts.reduce((s, v) => s + v, 0);
  const issueVat = percentOf(issueSubtotal, input.vatRate);
  const issueTotal = issueSubtotal + issueVat;
  return { returnTotal, issueAmounts, issueSubtotal, issueVat, issueTotal, difference: exchangeDifference(issueTotal, returnTotal) };
}

export type DerivedPaymentStatus = 'DUE' | 'PARTIAL' | 'PAID';
export function paymentStatus(total: number, paid: number): DerivedPaymentStatus {
  if (paid >= total) return 'PAID';
  if (paid <= 0) return 'DUE';
  return 'PARTIAL';
}

/**
 * Average cost after correcting the unit cost of `qty` already received (an opening line after lock,
 * plan.md 2026-12-10): the value difference lands on the stock still on hand. Past outs keep their
 * recorded cost. Nothing on hand → unchanged. Never below 0.
 */
export function revaluedAverageCost(
  onHandQty: number,
  currentAvg: number,
  qty: number,
  oldCost: number,
  newCost: number,
): number {
  if (onHandQty <= 0 || qty <= 0 || oldCost === newCost) return currentAvg;
  const shift = divRoundHalfUp(BigInt(newCost - oldCost) * BigInt(qty), BigInt(onHandQty));
  return Math.max(0, currentAvg + shift);
}
