import { describe, expect, it } from 'vitest';
import { twoWeeks } from './week';

const row = (date: string, total: string) => ({
  id: date,
  saleNo: 'S',
  date,
  customer: { id: null, code: null, name: 'Walk-in' },
  net: total,
  vat: '0',
  total,
  paid: total,
});

describe('twoWeeks', () => {
  it('adds sales per day and compares the last 7 days with the 7 before', () => {
    const r = twoWeeks(
      [row('2026-12-24', '100.00'), row('2026-12-24', '50.00'), row('2026-12-17', '100.00')],
      '2026-12-24',
    );
    expect(r.days).toHaveLength(14);
    expect(r.days[0]?.date).toBe('2026-12-11');
    expect(r.days[13]?.paisa).toBe(15_000);
    expect(r.week).toBe(15_000);
    expect(r.change).toBe(50);
  });
  it('has no comparison when the week before sold nothing', () => {
    expect(twoWeeks([], '2026-12-24').change).toBeNull();
  });
});
