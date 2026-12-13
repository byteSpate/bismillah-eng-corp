import type { PaymentStatus } from '@shared/enums';
import {
  posConfigSchema,
  saleListItemSchema,
  saleViewSchema,
  todaySummarySchema,
  type CreateSaleFormInput,
  type PosConfig,
  type SaleListItem,
  type SaleView,
  type TodaySummary,
} from '@shared/schemas/sales';
import { api, type ListMeta } from '../../lib/http';

export interface SaleListParams {
  page: number;
  limit: number;
  q: string;
  paymentStatus: PaymentStatus | undefined;
  customerId: string | undefined;
  from: string | undefined;
  to: string | undefined;
}

export const salesApi = {
  list: (p: SaleListParams): Promise<{ rows: SaleListItem[]; meta: ListMeta }> => api.list('/sales', saleListItemSchema, { ...p }),
  get: (id: string): Promise<SaleView> => api.get(`/sales/${id}`, saleViewSchema),
  todaySummary: (): Promise<TodaySummary> => api.get('/sales/today-summary', todaySummarySchema),
  posConfig: (): Promise<PosConfig> => api.get('/sales/pos-config', posConfigSchema),
  create: (input: CreateSaleFormInput, key: string): Promise<SaleView> => api.send('POST', '/sales', saleViewSchema, input, key),
  void: (id: string, reason: string): Promise<SaleView> => api.send('POST', `/sales/${id}/void`, saleViewSchema, { reason }),
  pdf: (id: string, no: string): Promise<void> => api.download(`/sales/${id}/pdf`, `${no}.pdf`),
};
