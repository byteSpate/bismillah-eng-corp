import { z } from 'zod';
import type { CASH_PAYMENT_METHODS, DocStatus, ExchangeSettlement, RefundStatus } from '@shared/enums';
import {
  exchangeListItemSchema,
  exchangeViewSchema,
  returnableSaleSchema,
  type CreateExchangeFormInput,
  type ExchangeListItem,
  type ExchangeView,
  type ReturnableSale,
} from '@shared/schemas/exchanges';
import { refundListItemSchema, refundViewSchema, type CreateRefundFormInput, type RefundListItem, type RefundView } from '@shared/schemas/refunds';
import { api, type ListMeta } from '../../lib/http';

export interface ExchangeListParams {
  page: number;
  limit: number;
  q: string;
  saleId: string | undefined;
  settlement: ExchangeSettlement | undefined;
  status: DocStatus | undefined;
  from: string | undefined;
  to: string | undefined;
}
export interface RefundListParams {
  page: number;
  limit: number;
  q: string;
  status: RefundStatus | undefined;
  customerId: string | undefined;
}
export type RefundMethod = (typeof CASH_PAYMENT_METHODS)[number];

export const exchangesApi = {
  returnable: (q: string): Promise<ReturnableSale[]> => api.get('/exchanges/returnable', z.array(returnableSaleSchema), { q }),
  list: (p: ExchangeListParams): Promise<{ rows: ExchangeListItem[]; meta: ListMeta }> => api.list('/exchanges', exchangeListItemSchema, { ...p }),
  get: (id: string): Promise<ExchangeView> => api.get(`/exchanges/${id}`, exchangeViewSchema),
  create: (input: CreateExchangeFormInput, key: string): Promise<ExchangeView> => api.send('POST', '/exchanges', exchangeViewSchema, input, key),
  void: (id: string, reason: string): Promise<ExchangeView> => api.send('POST', `/exchanges/${id}/void`, exchangeViewSchema, { reason }),
  pdf: (id: string, no: string): Promise<void> => api.download(`/exchanges/${id}/pdf`, `${no}.pdf`),
};

export const refundsApi = {
  list: (p: RefundListParams): Promise<{ rows: RefundListItem[]; meta: ListMeta }> => api.list('/refunds', refundListItemSchema, { ...p }),
  get: (id: string): Promise<RefundView> => api.get(`/refunds/${id}`, refundViewSchema),
  request: (input: CreateRefundFormInput, key: string): Promise<RefundView> => api.send('POST', '/refunds', refundViewSchema, input, key),
  approve: (id: string, input: { method: RefundMethod; reference: string | null }): Promise<RefundView> =>
    api.send('POST', `/refunds/${id}/approve`, refundViewSchema, input),
  reject: (id: string, note: string): Promise<RefundView> => api.send('POST', `/refunds/${id}/reject`, refundViewSchema, { note }),
  /** The refund voucher is the approval's payment out (PV-…). */
  voucherPdf: (paymentId: string, no: string): Promise<void> => api.download(`/payments/${paymentId}/pdf`, `${no}.pdf`),
};
