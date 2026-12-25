import { describe, expect, it } from 'vitest';
import { axisTicks, shortTaka } from './chart';

describe('axisTicks', () => {
  it('steps round numbers from 0 to at or above the largest value', () => {
    expect(axisTicks(4_709_000)).toEqual([0, 2_000_000, 4_000_000, 6_000_000]);
    expect(axisTicks(10_000)).toEqual([0, 2_500, 5_000, 7_500, 10_000]);
  });
  it('still draws an axis when there is nothing to show', () => {
    const ticks = axisTicks(0);
    expect(ticks[0]).toBe(0);
    expect(ticks.length).toBeGreaterThan(1);
  });
});

describe('shortTaka', () => {
  it('shortens to thousand, lakh and crore', () => {
    expect([50_000, 5_000_000, 25_000_000, 1_200_000_000].map(shortTaka)).toEqual([
      '500',
      '50K',
      '2.5L',
      '1.2Cr',
    ]);
  });
});
