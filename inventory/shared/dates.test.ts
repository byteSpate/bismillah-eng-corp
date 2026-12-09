import { describe, expect, it } from 'vitest';
import { bizDateSchema, formatBizDate, formatTime, isBizDate, toBizDate } from './dates';

describe('dates (Asia/Dhaka)', () => {
  it('uses the Dhaka calendar day, not UTC', () => {
    expect(toBizDate(new Date('2026-12-03T17:59:00Z'))).toBe('2026-12-03'); // 23:59 Dhaka
    expect(toBizDate(new Date('2026-12-03T18:00:00Z'))).toBe('2026-12-04'); // 00:00 Dhaka
  });
  it('validates real calendar dates', () => {
    expect(isBizDate('2026-02-28')).toBe(true);
    expect(isBizDate('2026-02-29')).toBe(false);
    expect(isBizDate('2028-02-29')).toBe(true);
    expect(isBizDate('2026-13-01')).toBe(false);
    expect(isBizDate('03-12-2026')).toBe(false);
    expect(bizDateSchema.safeParse('2026-12-03').success).toBe(true);
  });
  it('formats for the UI', () => {
    expect(formatBizDate('2026-12-03')).toBe('03 Dec 2026');
    expect(formatTime(new Date('2026-12-03T03:07:00Z'))).toBe('9:07 AM');
  });
});
