import type { ListQuery } from '@shared/schemas/common';

export interface PageWindow {
  skip: number;
  limit: number;
  page: number;
}
export function pageWindow(q: Pick<ListQuery, 'page' | 'limit'>): PageWindow {
  return { page: q.page, limit: q.limit, skip: (q.page - 1) * q.limit };
}

/** Escapes user text for a RegExp filter (never pass raw input into a query regex). */
export function escapeRegex(text: string): string {
  const backslash = String.fromCharCode(92);
  const special = '.*+?^${}()|[]' + backslash;
  return text.replace(/./gsu, (ch) => (special.includes(ch) ? backslash + ch : ch));
}
