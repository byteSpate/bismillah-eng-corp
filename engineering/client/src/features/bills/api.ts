import type { DocStatus, PaymentStatus } from '@shared/enums';
import { billListItemSchema, billViewSchema, type BillListItem, type BillView, type CreateBillFormInput } from '@shared/schemas/bills';
import { api, type ListMeta } from '../../lib/http';

export interface BillListParams {
  page: number;
  limit: number;
  q: string;
  supplierId?: string;
  vendorOrderId?: string;
  paymentStatus?: PaymentStatus;
  status?: DocStatus;
}

/** Supplier bills (trd.md §6.4 `/bills`). */
export const billsApi = {
  list: (p: BillListParams): Promise<{ rows: BillListItem[]; meta: ListMeta }> => api.list('/bills', billListItemSchema, { ...p }),
  get: (id: string): Promise<BillView> => api.get(`/bills/${id}`, billViewSchema),
  create: (input: CreateBillFormInput, key: string): Promise<BillView> => api.send('POST', '/bills', billViewSchema, input, key),
  void: (id: string, reason: string): Promise<BillView> => api.send('POST', `/bills/${id}/void`, billViewSchema, { reason }),
  attach: (id: string, file: File): Promise<BillView> => api.upload(`/bills/${id}/attachments`, billViewSchema, file),
  pdf: (id: string, billNo: string): Promise<void> => api.download(`/bills/${id}/pdf`, `${billNo}.pdf`),
  file: (fileId: string, name: string): Promise<void> => api.download(`/files/${fileId}`, name),
};
