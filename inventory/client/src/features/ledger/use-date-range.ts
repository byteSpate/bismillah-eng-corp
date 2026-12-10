import { isBizDate } from '@shared/dates';
import { useListParams } from '../../lib/use-list-params';

export interface DateRange {
  from: string | undefined;
  to: string | undefined;
}

/** A from–to date filter kept in the URL. An end before the start is reported, not sent. */
export function useDateRange(): {
  range: DateRange;
  raw: { from: string; to: string };
  error: string | null;
  set: (patch: Partial<{ from: string; to: string }>) => void;
} {
  const params = useListParams<'from' | 'to'>();
  const raw = { from: params.get('from'), to: params.get('to') };
  const from = isBizDate(raw.from) ? raw.from : undefined;
  const to = isBizDate(raw.to) ? raw.to : undefined;
  const error = from && to && from > to ? 'The end date is before the start date' : null;
  return {
    range: error ? { from, to: undefined } : { from, to },
    raw,
    error,
    set: (patch) => params.update(patch),
  };
}
