import { describe, expect, it } from 'vitest';
import { presetOf, presetRange } from './range';

describe('report date presets', () => {
  it('today, yesterday, this month and last month, across a year end', () => {
    expect(presetRange('today', '2026-01-01')).toEqual({ from: '2026-01-01', to: '2026-01-01' });
    expect(presetRange('yesterday', '2026-01-01')).toEqual({ from: '2025-12-31', to: '2025-12-31' });
    expect(presetRange('thisMonth', '2026-03-15')).toEqual({ from: '2026-03-01', to: '2026-03-15' });
    expect(presetRange('lastMonth', '2026-03-15')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(presetRange('lastMonth', '2026-01-10')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
  });

  it('names the preset a range matches', () => {
    expect(presetOf({ from: '2026-03-01', to: '2026-03-15' }, '2026-03-15')).toBe('thisMonth');
    expect(presetOf({ from: '2026-03-02', to: '2026-03-15' }, '2026-03-15')).toBeNull();
  });
});
