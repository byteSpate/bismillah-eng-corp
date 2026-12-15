import { describe, expect, it } from 'vitest';
import { formatMoney, formatQty } from './format';

describe('formatMoney', () => {
  it.each([
    [0, '৳ 0.00'],
    [5, '৳ 0.05'],
    [100000, '৳ 1,000.00'],
    [12345650, '৳ 1,23,456.50'],
    [1234567890, '৳ 1,23,45,678.90'],
    [-150000, '(৳ 1,500.00)'],
  ])('%i paisa → %s', (paisa, text) => {
    expect(formatMoney(paisa)).toBe(text);
  });
  it('can drop the symbol', () => {
    expect(formatMoney(12345650, { symbol: false })).toBe('1,23,456.50');
  });
});

describe('formatQty', () => {
  it.each([
    [0, '0'],
    [12500, '12.5'],
    [1000, '1'],
    [1, '0.001'],
    [123456000, '1,23,456'],
    [-2500, '-2.5'],
  ])('%i milli → %s', (milli, text) => {
    expect(formatQty(milli)).toBe(text);
  });
});
