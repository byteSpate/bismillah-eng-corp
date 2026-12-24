import { todayBizDate } from '@shared/dates';
import type { ReportRange } from '@shared/schemas/reports';

/** The date presets on the Reports page (app-flow.md §4.9): Today, Yesterday, This month, Last month. */
export const PRESETS = ['today', 'yesterday', 'thisMonth', 'lastMonth'] as const;
export type Preset = (typeof PRESETS)[number];
export const PRESET_LABELS: Record<Preset, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  thisMonth: 'This month',
  lastMonth: 'Last month',
};

/** A BizDate moved by whole days. */
export const shift = (date: string, days: number): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export function presetRange(preset: Preset, today: string = todayBizDate()): ReportRange {
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = shift(today, -1);
      return { from: y, to: y };
    }
    case 'thisMonth':
      return { from: firstOfMonth, to: today };
    case 'lastMonth': {
      const last = shift(firstOfMonth, -1);
      return { from: `${last.slice(0, 7)}-01`, to: last };
    }
  }
}

/** The preset a range matches, if any (to highlight its button). */
export function presetOf(range: ReportRange, today: string = todayBizDate()): Preset | null {
  return (
    PRESETS.find((p) => {
      const r = presetRange(p, today);
      return r.from === range.from && r.to === range.to;
    }) ?? null
  );
}
