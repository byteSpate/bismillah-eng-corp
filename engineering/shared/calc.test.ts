import { describe, expect, it } from 'vitest';
import {
  allocateProportionally,
  costValue,
  divRoundHalfUp,
  documentTotals,
  exchangeDifference,
  exchangeTotals,
  returnValue,
  saleLineNets,
  landedUnitCosts,
  lineValue,
  movingAverageCost,
  paymentStatus,
  percentOf,
  purchaseTotals,
  revaluedAverageCost,
} from './calc';

describe('divRoundHalfUp', () => {
  it.each([
    [5n, 2n, 3],
    [4n, 2n, 2],
    [7n, 3n, 2],
    [8n, 3n, 3],
    [-5n, 2n, -2],
    [-7n, 3n, -2],
    [-8n, 3n, -3],
    [5n, -2n, -2],
    [0n, 7n, 0],
  ])('%i / %i = %i', (n, d, expected) => {
    expect(divRoundHalfUp(n, d)).toBe(expected);
  });
  it('throws on division by zero', () => {
    expect(() => divRoundHalfUp(1n, 0n)).toThrow(RangeError);
  });
});

describe('percentOf (rate = percent × 100)', () => {
  it('rounds half-up to the paisa', () => {
    expect(percentOf(10000, 1500)).toBe(1500); // 15% of ৳100.00
    expect(percentOf(333, 1500)).toBe(50); // 49.95 → 50
    expect(percentOf(330, 1500)).toBe(50); // 49.5 → 50
    expect(percentOf(329, 1500)).toBe(49); // 49.35 → 49
    expect(percentOf(12345, 0)).toBe(0);
    expect(percentOf(100, 750)).toBe(8); // 7.5 → 8
  });
});

describe('lineValue and costValue', () => {
  it('multiplies milli-qty by price with half-up rounding', () => {
    expect(lineValue(2000, 35000)).toBe(70000); // 2 × ৳350
    expect(lineValue(12500, 2800)).toBe(35000); // 12.5 m × ৳28
    expect(lineValue(1, 1)).toBe(0); // 0.001 × 0.01 → 0
    expect(lineValue(500, 1)).toBe(1); // 0.5 × 0.01 = 0.005 → 0.01
  });
  it('handles large values without precision loss', () => {
    expect(lineValue(9_000_000_000, 999_999_999)).toBe(8_999_999_991_000_000);
  });
  it('values stock at cost', () => {
    expect(costValue(25000, 412500)).toBe(103125); // 25 × ৳41.25 = ৳1031.25
  });
});

describe('documentTotals', () => {
  it('computes subtotal, taxable, VAT and total (trd §5.3 sale example)', () => {
    const t = documentTotals({
      lines: [
        { qty: 2000, unitPrice: 35000, discount: 0 },
        { qty: 12500, unitPrice: 2800, discount: 0 },
      ],
      discount: 0,
      vatRate: 0,
      extraCharges: 0,
    });
    expect(t).toEqual({ lineAmounts: [70000, 35000], subtotal: 105000, taxable: 105000, vat: 0, total: 105000 });
  });

  it('applies line discount, header discount, VAT and extra charges in order', () => {
    const t = documentTotals({
      lines: [{ qty: 3000, unitPrice: 10000, discount: 1000 }],
      discount: 2000,
      vatRate: 1500,
      extraCharges: 500,
    });
    expect(t.subtotal).toBe(29000);
    expect(t.taxable).toBe(27000);
    expect(t.vat).toBe(4050);
    expect(t.total).toBe(31550);
  });

  it('rejects discounts larger than the value', () => {
    expect(() =>
      documentTotals({ lines: [{ qty: 1000, unitPrice: 100, discount: 101 }], discount: 0, vatRate: 0, extraCharges: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      documentTotals({ lines: [{ qty: 1000, unitPrice: 100, discount: 0 }], discount: 101, vatRate: 0, extraCharges: 0 }),
    ).toThrow(RangeError);
  });
});

describe('allocateProportionally', () => {
  it('always sums to the amount', () => {
    const parts = allocateProportionally(100, [1, 1, 1]);
    expect(parts).toEqual([34, 33, 33]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100);
  });
  it('gives the remainder to the largest fractional parts', () => {
    expect(allocateProportionally(10, [1, 2])).toEqual([3, 7]);
    expect(allocateProportionally(5, [3, 3, 4])).toEqual([2, 1, 2]); // 1.5, 1.5, 2 → tie goes to the earlier line
  });
  it('allocates negative amounts symmetrically', () => {
    expect(allocateProportionally(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
  });
  it('handles zero weights', () => {
    expect(allocateProportionally(0, [0, 0])).toEqual([0, 0]);
    expect(() => allocateProportionally(1, [0, 0])).toThrow(RangeError);
    expect(() => allocateProportionally(1, [-1, 2])).toThrow(RangeError);
  });
});

describe('landedUnitCosts', () => {
  it('spreads other charges minus header discount by line value; VAT excluded', () => {
    // 100 × ৳42.50 = ৳4250 and 10 × ৳50 = ৳500; charges ৳300, discount ৳50 → +৳250 split 4250:500
    const costs = landedUnitCosts(
      [
        { qty: 100000, unitCost: 4250, discount: 0 },
        { qty: 10000, unitCost: 5000, discount: 0 },
      ],
      5000,
      30000,
    );
    // shares: 22368 + 2632 = 25000 paisa
    expect(costs).toEqual([447368, 526320]);
  });
  it('with no charges, landed cost equals the line cost per unit', () => {
    expect(landedUnitCosts([{ qty: 3000, unitCost: 1000, discount: 0 }], 0, 0)).toEqual([100000]);
  });
  it('rejects zero quantity', () => {
    expect(() => landedUnitCosts([{ qty: 0, unitCost: 1000, discount: 0 }], 0, 0)).toThrow(RangeError);
  });
});

describe('movingAverageCost', () => {
  it('weights the new cost by quantity', () => {
    // 10 @ ৳40 + 30 @ ৳44 → ৳43
    expect(movingAverageCost(10000, 400000, 30000, 440000)).toBe(430000);
  });
  it('takes the incoming cost when stock is empty or negative', () => {
    expect(movingAverageCost(0, 999999, 5000, 120000)).toBe(120000);
    expect(movingAverageCost(-1000, 100, 5000, 120000)).toBe(120000);
  });
  it('rounds half-up', () => {
    expect(movingAverageCost(1000, 1, 1000, 2)).toBe(2); // 1.5 → 2
  });
  it('rejects a non-positive incoming qty', () => {
    expect(() => movingAverageCost(1000, 1, 0, 2)).toThrow(RangeError);
  });
});

describe('exchangeDifference and paymentStatus', () => {
  it('positive means the customer pays, negative means credit', () => {
    expect(exchangeDifference(50000, 30000)).toBe(20000);
    expect(exchangeDifference(30000, 50000)).toBe(-20000);
  });
  it('derives DUE / PARTIAL / PAID', () => {
    expect(paymentStatus(1000, 0)).toBe('DUE');
    expect(paymentStatus(1000, 1)).toBe('PARTIAL');
    expect(paymentStatus(1000, 1000)).toBe('PAID');
    expect(paymentStatus(1000, 1200)).toBe('PAID');
    expect(paymentStatus(0, 0)).toBe('PAID');
  });
});

describe('revaluedAverageCost (opening cost correction after lock)', () => {
  it('puts the whole value difference on what is still on hand', () => {
    // 10 opened at 100, 4 sold, 6 left at avg 100; the cost was really 110 → +10×10 over 6 = +16.67
    expect(revaluedAverageCost(6000, 1_000_000, 10_000, 1_000_000, 1_100_000)).toBe(1_166_667);
  });
  it('leaves the average alone when nothing is on hand or the cost is the same', () => {
    expect(revaluedAverageCost(0, 500, 1000, 500, 900)).toBe(500);
    expect(revaluedAverageCost(1000, 500, 1000, 500, 500)).toBe(500);
  });
  it('never goes below zero', () => {
    expect(revaluedAverageCost(1000, 100, 10_000, 500, 0)).toBe(0);
  });
});

describe('purchaseTotals (FR-A3-02)', () => {
  it('totals lines, header discount, VAT and charges; landed cost leaves VAT out', () => {
    // 10 × 100.00 − 50.00 = 950.00; 5 × 10.00 = 50.00; subtotal 1000.00
    const t = purchaseTotals({
      lines: [
        { qty: 10_000, unitCost: 10_000, discount: 5_000 },
        { qty: 5_000, unitCost: 1_000, discount: 0 },
      ],
      discount: 10_000,
      vatAmount: 7_500,
      otherCharges: 30_000,
    });
    expect(t.lineTotals).toEqual([95_000, 5_000]);
    expect(t.subtotal).toBe(100_000);
    expect(t.total).toBe(100_000 - 10_000 + 7_500 + 30_000);
    // +200.00 net charges split 190.00 / 10.00 → 1140.00 / 10 and 60.00 / 5
    expect(t.landedUnitCosts).toEqual([1_140_000, 120_000]);
  });
  it('refuses a discount above the subtotal', () => {
    expect(() =>
      purchaseTotals({ lines: [{ qty: 1_000, unitCost: 100, discount: 0 }], discount: 101, vatAmount: 0, otherCharges: 0 }),
    ).toThrow(RangeError);
  });
});

describe('saleLineNets, returnValue and exchangeTotals (FR-A5-03, owner 2026-12-13)', () => {
  it('shares the invoice discount, then the VAT, over the lines; the nets add up to the total less extra charges', () => {
    // Lines ৳100 and ৳300, ৳40 off, 15% VAT on ৳360 = ৳54: total ৳414.
    const nets = saleLineNets([10_000, 30_000], 4_000, 5_400);
    expect(nets).toEqual([10_350, 31_050]);
    expect(nets.reduce((s, n) => s + n, 0)).toBe(41_400);
  });

  it('values part returns on the running total, so returning all of it in any steps gives exactly the net', () => {
    // 3 units sold for ৳100.00: 33.33 + 33.34 + 33.33.
    expect(returnValue(10_000, 3_000, 0, 1_000)).toBe(3_333);
    expect(returnValue(10_000, 3_000, 1_000, 1_000)).toBe(3_334);
    expect(returnValue(10_000, 3_000, 2_000, 1_000)).toBe(3_333);
    expect(returnValue(10_000, 3_000, 0, 3_000)).toBe(10_000);
    expect(() => returnValue(10_000, 3_000, 2_000, 2_000)).toThrow(RangeError);
  });

  it("charges replacements the sale's VAT rate, and gives the difference", () => {
    const t = exchangeTotals({ returnValues: [10_350], issueLines: [{ qty: 1_000, unitPrice: 5_000 }], vatRate: 1500 });
    expect(t).toEqual({ returnTotal: 10_350, issueAmounts: [5_000], issueSubtotal: 5_000, issueVat: 750, issueTotal: 5_750, difference: -4_600 });
    expect(exchangeTotals({ returnValues: [5_000], issueLines: [], vatRate: 0 }).difference).toBe(-5_000);
  });
});
