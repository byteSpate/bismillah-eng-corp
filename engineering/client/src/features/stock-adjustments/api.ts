import {
  stockAdjustmentListItemSchema,
  stockAdjustmentViewSchema,
  type CreateStockAdjustmentFormInput,
  type StockAdjustmentListItem,
  type StockAdjustmentView,
} from '@shared/schemas/adjustments';
import { api, type ListMeta } from '../../lib/http';

export interface StockAdjustmentListParams {
  page: number;
  limit: number;
  q: string;
}

/** Stock adjustments after a count (trd.md §6.4 `/stock-adjustments`). */
export const stockAdjustmentsApi = {
  list: (p: StockAdjustmentListParams): Promise<{ rows: StockAdjustmentListItem[]; meta: ListMeta }> =>
    api.list('/stock-adjustments', stockAdjustmentListItemSchema, { ...p }),
  get: (id: string): Promise<StockAdjustmentView> => api.get(`/stock-adjustments/${id}`, stockAdjustmentViewSchema),
  create: (input: CreateStockAdjustmentFormInput, key: string): Promise<StockAdjustmentView> =>
    api.send('POST', '/stock-adjustments', stockAdjustmentViewSchema, input, key),
};
