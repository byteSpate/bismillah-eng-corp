import type { SupplierReturnState } from '@shared/enums';
import {
  supplierReturnListItemSchema,
  supplierReturnViewSchema,
  type CreateSupplierReturnFormInput,
  type SettleSupplierReturnFormInput,
  type SupplierReturnListItem,
  type SupplierReturnView,
} from '@shared/schemas/supplier-returns';
import { api, type ListMeta } from '../../lib/http';

export interface SupplierReturnListParams {
  page: number;
  limit: number;
  q: string;
  state: SupplierReturnState | undefined;
  from: string | undefined;
  to: string | undefined;
}
export type SettleKind = 'replacements' | 'credit';

/** Supplier returns (trd.md §6.4 `/supplier-returns`). */
export const supplierReturnsApi = {
  list: (p: SupplierReturnListParams): Promise<{ rows: SupplierReturnListItem[]; meta: ListMeta }> => api.list('/supplier-returns', supplierReturnListItemSchema, { ...p }),
  get: (id: string): Promise<SupplierReturnView> => api.get(`/supplier-returns/${id}`, supplierReturnViewSchema),
  create: (input: CreateSupplierReturnFormInput, key: string): Promise<SupplierReturnView> => api.send('POST', '/supplier-returns', supplierReturnViewSchema, input, key),
  settle: (id: string, kind: SettleKind, input: SettleSupplierReturnFormInput, key: string): Promise<SupplierReturnView> =>
    api.send('POST', `/supplier-returns/${id}/${kind}`, supplierReturnViewSchema, input, key),
  void: (id: string, reason: string): Promise<SupplierReturnView> => api.send('POST', `/supplier-returns/${id}/void`, supplierReturnViewSchema, { reason }),
  pdf: (id: string, returnNo: string): Promise<void> => api.download(`/supplier-returns/${id}/pdf`, `${returnNo}.pdf`),
};
