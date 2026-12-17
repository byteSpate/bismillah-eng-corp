import type { DocStatus } from '@shared/enums';
import {
  stockReceiptListItemSchema,
  stockReceiptViewSchema,
  type CreateStockReceiptFormInput,
  type StockReceiptListItem,
  type StockReceiptView,
} from '@shared/schemas/stock-receipts';
import { api, type ListMeta } from '../../lib/http';

export interface StockReceiptListParams {
  page: number;
  limit: number;
  q: string;
  status?: DocStatus;
  vendorOrderId?: string;
}

/** Stock receipts (trd.md §6.4 `/stock-receipts`). */
export const stockReceiptsApi = {
  list: (p: StockReceiptListParams): Promise<{ rows: StockReceiptListItem[]; meta: ListMeta }> =>
    api.list('/stock-receipts', stockReceiptListItemSchema, { ...p }),
  get: (id: string): Promise<StockReceiptView> => api.get(`/stock-receipts/${id}`, stockReceiptViewSchema),
  create: (input: CreateStockReceiptFormInput, key: string): Promise<StockReceiptView> =>
    api.send('POST', '/stock-receipts', stockReceiptViewSchema, input, key),
  void: (id: string, reason: string): Promise<StockReceiptView> =>
    api.send('POST', `/stock-receipts/${id}/void`, stockReceiptViewSchema, { reason }),
  pdf: (id: string, receiptNo: string): Promise<void> => api.download(`/stock-receipts/${id}/pdf`, `${receiptNo}.pdf`),
};
