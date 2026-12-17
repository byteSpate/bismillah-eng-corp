import { importResultSchema, type ImportResult } from '@shared/schemas/common';
import { supplierViewSchema, type SupplierFormInput, type SupplierView } from '@shared/schemas/parties';
import { ledgerViewSchema, type LedgerView } from '@shared/schemas/ledger';
import { api, type ListMeta } from '../../lib/http';
import type { DateRange } from '../ledger/use-date-range';

export interface SupplierListParams {
  page: number;
  limit: number;
  q: string;
  active: 'true' | 'false' | undefined;
  subcontractor: 'true' | 'false' | undefined;
}
export type SupplierPatch = Partial<SupplierFormInput> & { isActive?: boolean };

export const suppliersApi = {
  get: (id: string): Promise<SupplierView> => api.get(`/suppliers/${id}`, supplierViewSchema),
  ledger: (id: string, r: DateRange): Promise<LedgerView> => api.get(`/suppliers/${id}/ledger`, ledgerViewSchema, { from: r.from, to: r.to }),
  list: (p: SupplierListParams): Promise<{ rows: SupplierView[]; meta: ListMeta }> =>
    api.list('/suppliers', supplierViewSchema, { page: p.page, limit: p.limit, q: p.q, active: p.active, subcontractor: p.subcontractor }),
  create: (input: SupplierFormInput): Promise<SupplierView> => api.send('POST', '/suppliers', supplierViewSchema, input),
  update: (id: string, input: SupplierPatch): Promise<SupplierView> =>
    api.send('PATCH', `/suppliers/${id}`, supplierViewSchema, input),
  importFile: (file: File, commit: boolean): Promise<ImportResult> =>
    api.upload('/suppliers/import', importResultSchema, file, commit ? { commit: 'true' } : undefined),
  exportFile: (): Promise<void> => api.download('/suppliers/export', 'suppliers.xlsx'),
  template: (): Promise<void> => api.download('/suppliers/export', 'suppliers-template.xlsx', { template: 'true' }),
};
