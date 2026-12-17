import type { DocStatus, PaymentStatus } from '@shared/enums';
import {
  engInvoiceListItemSchema,
  engInvoiceViewSchema,
  type CreateEngInvoiceFormInput,
  type EngInvoiceListItem,
  type EngInvoiceView,
} from '@shared/schemas/eng-invoices';
import { api, type ListMeta } from '../../lib/http';

export interface EngInvoiceListParams {
  page: number;
  limit: number;
  q: string;
  orderId?: string;
  paymentStatus?: PaymentStatus;
  status?: DocStatus;
}

/** Engineering invoices (trd.md §6.4 `/eng-invoices`). */
export const engInvoicesApi = {
  list: (p: EngInvoiceListParams): Promise<{ rows: EngInvoiceListItem[]; meta: ListMeta }> => api.list('/eng-invoices', engInvoiceListItemSchema, { ...p }),
  get: (id: string): Promise<EngInvoiceView> => api.get(`/eng-invoices/${id}`, engInvoiceViewSchema),
  create: (input: CreateEngInvoiceFormInput, key: string): Promise<EngInvoiceView> => api.send('POST', '/eng-invoices', engInvoiceViewSchema, input, key),
  void: (id: string, reason: string): Promise<EngInvoiceView> => api.send('POST', `/eng-invoices/${id}/void`, engInvoiceViewSchema, { reason }),
  pdf: (id: string, invoiceNo: string): Promise<void> => api.download(`/eng-invoices/${id}/pdf`, `${invoiceNo}.pdf`),
};
