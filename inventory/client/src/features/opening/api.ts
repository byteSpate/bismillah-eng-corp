import { z } from 'zod';
import { importResultSchema, type ImportResult } from '@shared/schemas/common';
import {
  openingLineViewSchema,
  openingViewSchema,
  type OpeningChangeFormInput,
  type OpeningLineFormInput,
  type OpeningLineView,
  type OpeningView,
} from '@shared/schemas/opening';
import { api, type ListMeta } from '../../lib/http';

export interface OpeningLineParams {
  page: number;
  limit: number;
  q: string;
}

const putResultSchema = z.object({ saved: z.number(), removed: z.number() });

export const openingApi = {
  get: (): Promise<OpeningView> => api.get('/opening', openingViewSchema),
  setDate: (asOfDate: string): Promise<OpeningView> => api.send('PUT', '/opening', openingViewSchema, { asOfDate }),
  lines: (p: OpeningLineParams): Promise<{ rows: OpeningLineView[]; meta: ListMeta }> =>
    api.list('/opening/stock-lines', openingLineViewSchema, { page: p.page, limit: p.limit, q: p.q }),
  putLines: (lines: OpeningLineFormInput[]) => api.send('PUT', '/opening/stock-lines', putResultSchema, { lines }),
  lock: (): Promise<OpeningView> => api.send('POST', '/opening/lock', openingViewSchema),
  change: (input: OpeningChangeFormInput): Promise<OpeningView> => api.send('POST', '/opening/changes', openingViewSchema, input),
  importFile: (file: File, commit: boolean): Promise<ImportResult> =>
    api.upload('/opening/stock-lines/import', importResultSchema, file, commit ? { commit: 'true' } : undefined),
  exportFile: (): Promise<void> => api.download('/opening/stock-lines/export', 'opening-stock.xlsx'),
  template: (): Promise<void> => api.download('/opening/stock-lines/export', 'opening-stock-template.xlsx', { template: 'true' }),
};
