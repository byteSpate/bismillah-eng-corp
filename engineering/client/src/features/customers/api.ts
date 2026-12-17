import type { CustomerType } from '@shared/enums';
import { importResultSchema, type ImportResult } from '@shared/schemas/common';
import { customerViewSchema, type CustomerFormInput, type CustomerView } from '@shared/schemas/parties';
import { ledgerViewSchema, type LedgerView } from '@shared/schemas/ledger';
import { api, type ListMeta } from '../../lib/http';
import type { DateRange } from '../ledger/use-date-range';

export interface CustomerListParams {
  page: number;
  limit: number;
  q: string;
  type: CustomerType | undefined;
  active: 'true' | 'false' | undefined;
}
/** The API takes the decimal strings the form holds. */
export type CustomerPatch = Partial<CustomerFormInput> & { isActive?: boolean };

export const customersApi = {
  get: (id: string): Promise<CustomerView> => api.get(`/customers/${id}`, customerViewSchema),
  ledger: (id: string, r: DateRange): Promise<LedgerView> => api.get(`/customers/${id}/ledger`, ledgerViewSchema, { from: r.from, to: r.to }),
  statement: (id: string, code: string, r: DateRange): Promise<void> =>
    api.download(`/customers/${id}/ledger.pdf`, `statement-${code}.pdf`, { from: r.from, to: r.to }),
  list: (p: CustomerListParams): Promise<{ rows: CustomerView[]; meta: ListMeta }> =>
    api.list('/customers', customerViewSchema, { page: p.page, limit: p.limit, q: p.q, type: p.type, active: p.active }),
  create: (input: CustomerFormInput): Promise<CustomerView> => api.send('POST', '/customers', customerViewSchema, input),
  update: (id: string, input: CustomerPatch): Promise<CustomerView> =>
    api.send('PATCH', `/customers/${id}`, customerViewSchema, input),
  importFile: (file: File, commit: boolean): Promise<ImportResult> =>
    api.upload('/customers/import', importResultSchema, file, commit ? { commit: 'true' } : undefined),
  exportFile: (): Promise<void> => api.download('/customers/export', 'customers.xlsx'),
  template: (): Promise<void> => api.download('/customers/export', 'customers-template.xlsx', { template: 'true' }),
};
