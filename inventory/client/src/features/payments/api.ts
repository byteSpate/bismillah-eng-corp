import type { DocStatus, PaymentMethod } from '@shared/enums';
import {
  customerDuesSchema,
  paymentListItemSchema,
  paymentViewSchema,
  supplierDuesSchema,
  type CreatePaymentFormInput,
  type CreateReceiptFormInput,
  type CustomerDues,
  type PaymentListItem,
  type PaymentView,
  type SupplierDues,
} from '@shared/schemas/payments';
import { api, type ListMeta } from '../../lib/http';

export interface PaymentListParams {
  page: number;
  limit: number;
  q: string;
  method: PaymentMethod | undefined;
  status: DocStatus | undefined;
}

export interface ReceiptListParams extends PaymentListParams {
  customerId: string | undefined;
}

/** Payments (trd.md §6.4 `/payments`): supplier vouchers (OUT) and customer money receipts (IN). */
export const paymentsApi = {
  list: (p: PaymentListParams): Promise<{ rows: PaymentListItem[]; meta: ListMeta }> => api.list('/payments', paymentListItemSchema, { ...p }),
  dues: (supplierId: string): Promise<SupplierDues> => api.get('/payments/dues', supplierDuesSchema, { supplierId }),
  receipts: (p: ReceiptListParams): Promise<{ rows: PaymentListItem[]; meta: ListMeta }> => api.list('/payments', paymentListItemSchema, { ...p, direction: 'IN' }),
  customerDues: (customerId: string): Promise<CustomerDues> => api.get('/payments/customer-dues', customerDuesSchema, { customerId }),
  receive: (input: CreateReceiptFormInput, key: string): Promise<PaymentView> => api.send('POST', '/payments', paymentViewSchema, input, key),
  get: (id: string): Promise<PaymentView> => api.get(`/payments/${id}`, paymentViewSchema),
  create: (input: CreatePaymentFormInput, key: string): Promise<PaymentView> => api.send('POST', '/payments', paymentViewSchema, input, key),
  void: (id: string, reason: string): Promise<PaymentView> => api.send('POST', `/payments/${id}/void`, paymentViewSchema, { reason }),
  pdf: (id: string, no: string): Promise<void> => api.download(`/payments/${id}/pdf`, `${no}.pdf`),
};
