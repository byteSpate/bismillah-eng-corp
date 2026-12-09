import { describe, expect, it } from 'vitest';
import {
  costSchema,
  fromCost,
  fromMilli,
  fromPaisa,
  fromRate,
  moneySchema,
  qtySchema,
  toCost,
  toMilli,
  toPaisa,
  toRate,
} from './units';

describe('units: money', () => {
  it.each([
    ['1250.00', 125000],
    ['1250', 125000],
    ['0.5', 50],
    ['0.05', 5],
    ['0', 0],
    ['-12.30', -1230],
    [' 7.10 ', 710],
  ])('toPaisa(%s) = %i', (input, expected) => {
    expect(toPaisa(input)).toBe(expected);
  });

  it.each([
    [125000, '1250.00'],
    [5, '0.05'],
    [0, '0.00'],
    [-1230, '-12.30'],
    [-5, '-0.05'],
  ])('fromPaisa(%i) = %s', (input, expected) => {
    expect(fromPaisa(input)).toBe(expected);
  });

  it('rejects more than 2 decimals, non-numbers and floats', () => {
    expect(() => toPaisa('1.005')).toThrow(RangeError);
    expect(() => toPaisa('abc')).toThrow(RangeError);
    expect(() => toPaisa('1e3')).toThrow(RangeError);
    expect(() => fromPaisa(1.5)).toThrow(RangeError);
  });

  it('rejects values beyond a safe integer', () => {
    expect(() => toPaisa('999999999999999999')).toThrow(RangeError);
  });

  it('round-trips', () => {
    for (const v of ['0.01', '99.99', '123456789.10']) expect(fromPaisa(toPaisa(v))).toBe(v);
  });
});

describe('units: qty and cost', () => {
  it('converts qty to milli-units and back', () => {
    expect(toMilli('12.5')).toBe(12500);
    expect(toMilli('3')).toBe(3000);
    expect(toMilli('0.001')).toBe(1);
    expect(fromMilli(12500)).toBe('12.500');
    expect(fromMilli(1)).toBe('0.001');
    expect(() => toMilli('1.0001')).toThrow(RangeError);
  });

  it('converts cost (paisa × 100) and back', () => {
    expect(toCost('41.25')).toBe(412500);
    expect(toCost('41.2567')).toBe(412567);
    expect(fromCost(412500)).toBe('41.2500');
    expect(() => toCost('1.00001')).toThrow(RangeError);
  });
});

describe('units: zod schemas', () => {
  it('parse decimal strings into integers', () => {
    expect(moneySchema.parse('10.50')).toBe(1050);
    expect(qtySchema.parse('2.25')).toBe(2250);
    expect(costSchema.parse('1.2345')).toBe(12345);
  });

  it('reject negatives, extra decimals and numbers', () => {
    expect(moneySchema.safeParse('-1').success).toBe(false);
    expect(moneySchema.safeParse('1.234').success).toBe(false);
    expect(moneySchema.safeParse(10).success).toBe(false);
    expect(qtySchema.safeParse('1.2345').success).toBe(false);
  });

  it('reports a too-large value as a validation issue, not a crash', () => {
    const r = moneySchema.safeParse('99999999999999999');
    expect(r.success).toBe(false);
  });
});

describe('units: rate', () => {
  it('converts percent strings to percent × 100 and back', () => {
    expect(toRate('15')).toBe(1500);
    expect(toRate('7.5')).toBe(750);
    expect(toRate('0')).toBe(0);
    expect(fromRate(1500)).toBe('15');
    expect(fromRate(750)).toBe('7.5');
    expect(fromRate(1234)).toBe('12.34');
    expect(fromRate(0)).toBe('0');
    expect(() => toRate('7.555')).toThrow(RangeError);
  });
});
