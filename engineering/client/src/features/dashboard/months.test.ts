import { describe, expect, it } from 'vitest';
import { lastMonths } from './months';

describe('lastMonths', () => {
  it('goes back over a year end and stops at today', () => {
    expect(lastMonths('2027-02-10', 3)).toEqual([
      { from: '2026-12-01', to: '2026-12-31' },
      { from: '2027-01-01', to: '2027-01-31' },
      { from: '2027-02-01', to: '2027-02-10' },
    ]);
  });
});
