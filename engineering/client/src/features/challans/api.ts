import type { DocStatus } from '@shared/enums';
import {
  challanListItemSchema,
  challanViewSchema,
  type ChallanListItem,
  type ChallanView,
  type CreateChallanFormInput,
} from '@shared/schemas/challans';
import { api, type ListMeta } from '../../lib/http';

export interface ChallanListParams {
  page: number;
  limit: number;
  q: string;
  orderId?: string;
  status?: DocStatus;
  invoiced?: 'true' | 'false';
}

/** Challans (trd.md §6.4 `/challans`). */
export const challansApi = {
  list: (p: ChallanListParams): Promise<{ rows: ChallanListItem[]; meta: ListMeta }> => api.list('/challans', challanListItemSchema, { ...p }),
  get: (id: string): Promise<ChallanView> => api.get(`/challans/${id}`, challanViewSchema),
  create: (input: CreateChallanFormInput, key: string): Promise<ChallanView> => api.send('POST', '/challans', challanViewSchema, input, key),
  void: (id: string, reason: string): Promise<ChallanView> => api.send('POST', `/challans/${id}/void`, challanViewSchema, { reason }),
  pdf: (id: string, challanNo: string): Promise<void> => api.download(`/challans/${id}/pdf`, `${challanNo}.pdf`),
};
