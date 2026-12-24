import { useCallback, useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { useDebounced } from './use-debounced';

type Patch<K extends string> = Partial<Record<K | 'page', string | number | undefined>>;

/**
 * List filters, search and paging live in the URL (ai-rules.md §5), so a list can be bookmarked,
 * shared and restored with Back. Changing any filter returns to page 1.
 */
export function useListParams<K extends string>() {
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();

  const get = useCallback((key: K): string => params.get(key) ?? '', [params]);
  const pageValue = Number(params.get('page') ?? '1');
  const page = Number.isInteger(pageValue) && pageValue > 0 ? pageValue : 1;

  const update = useCallback(
    (patch: Patch<K>) => {
      // A search still settling when a row is opened must not land on the page being opened.
      if (window.location.pathname !== pathname) return;
      setParams(
        () => {
          // Start from the live URL, not React Router's `prev`: that is the query string of the last
          // render, so two quick changes (From, then To) would make the second drop the first.
          const next = new URLSearchParams(window.location.search);
          for (const [key, value] of Object.entries(patch)) {
            if (value === undefined || value === '') next.delete(key);
            else next.set(key, String(value));
          }
          if (!('page' in patch)) next.delete('page');
          if (next.get('page') === '1') next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setParams, pathname],
  );

  return { get, page, update };
}

/**
 * A search box over a URL param: typing updates the box at once and the URL (and so the query)
 * once the user pauses.
 */
export function useSearchBox(urlValue: string, onSettled: (value: string) => void, delay = 300) {
  const [text, setText] = useState(urlValue);
  const settled = useDebounced(text.trim(), delay);
  useEffect(() => {
    if (settled !== urlValue) onSettled(settled);
  }, [settled, urlValue, onSettled]);
  return [text, setText] as const;
}
