import type { PaymentStatus, ReceiveStatus } from '@shared/enums';
import {
  pendingItemSchema,
  purchaseListItemSchema,
  purchaseViewSchema,
  type CreatePurchaseFormInput,
  type PendingItem,
  type PurchaseListItem,
  type PurchaseView,
  type ReceiptFormInput,
} from '@shared/schemas/purchases';
import { api, type ListMeta } from '../../lib/http';

export interface PurchaseListParams {
  page: number;
  limit: number;
  q: string;
  paymentStatus: PaymentStatus | undefined;
  receiveStatus: ReceiveStatus | undefined;
  supplierId: string | undefined;
  from: string | undefined;
  to: string | undefined;
}
export interface PendingParams {
  page: number;
  limit: number;
  q: string;
}

/** A fresh Idempotency-Key for one save (trd.md §5.2). Kept until that save succeeds. */
export const newRequestKey = (): string => crypto.randomUUID();

export const purchasesApi = {
  list: (p: PurchaseListParams): Promise<{ rows: PurchaseListItem[]; meta: ListMeta }> =>
    api.list('/purchases', purchaseListItemSchema, { ...p }),
  pending: (p: PendingParams): Promise<{ rows: PendingItem[]; meta: ListMeta }> =>
    api.list('/purchases/pending', pendingItemSchema, { page: p.page, limit: p.limit, q: p.q }),
  get: (id: string): Promise<PurchaseView> => api.get(`/purchases/${id}`, purchaseViewSchema),
  create: (input: CreatePurchaseFormInput, key: string): Promise<PurchaseView> =>
    api.send('POST', '/purchases', purchaseViewSchema, input, key),
  receive: (id: string, input: ReceiptFormInput, key: string): Promise<PurchaseView> =>
    api.send('POST', `/purchases/${id}/receipts`, purchaseViewSchema, input, key),
  void: (id: string, reason: string): Promise<PurchaseView> => api.send('POST', `/purchases/${id}/void`, purchaseViewSchema, { reason }),
  pdf: (id: string, no: string): Promise<void> => api.download(`/purchases/${id}/pdf`, `${no}.pdf`),
};
