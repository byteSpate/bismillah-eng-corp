import type { DocStatus, PaymentDirection, PaymentMethod } from '@shared/enums';
import {
  customerDuesSchema,
  paymentListItemSchema,
  paymentViewSchema,
  supplierDuesSchema,
  type CustomerDues,
  type PaymentFormInput,
  type PaymentListItem,
  type PaymentView,
  type SupplierDues,
} from '@shared/schemas/payments';
import { api, type ListMeta } from '../../lib/http';

export interface PaymentListParams {
  direction: PaymentDirection;
  page: number;
  limit: number;
  q: string;
  method: PaymentMethod | undefined;
  status: DocStatus | undefined;
}

/** What the form sends: its values plus the direction and the party (the server checks the rest). */
export type RecordPaymentInput = PaymentFormInput & ({ direction: 'OUT'; supplierId: string } | { direction: 'IN'; customerId: string });

/** Engineering payments (trd.md §6.4 `/payments`): money receipts in, payment vouchers out. Admin only. */
export const paymentsApi = {
  list: (p: PaymentListParams): Promise<{ rows: PaymentListItem[]; meta: ListMeta }> => api.list('/payments', paymentListItemSchema, { ...p }),
  supplierDues: (supplierId: string): Promise<SupplierDues> => api.get('/payments/dues', supplierDuesSchema, { supplierId }),
  customerDues: (customerId: string): Promise<CustomerDues> => api.get('/payments/customer-dues', customerDuesSchema, { customerId }),
  get: (id: string): Promise<PaymentView> => api.get(`/payments/${id}`, paymentViewSchema),
  record: (input: RecordPaymentInput, key: string): Promise<PaymentView> => api.send('POST', '/payments', paymentViewSchema, input, key),
  void: (id: string, reason: string): Promise<PaymentView> => api.send('POST', `/payments/${id}/void`, paymentViewSchema, { reason }),
  pdf: (id: string, no: string): Promise<void> => api.download(`/payments/${id}/pdf`, `${no}.pdf`),
};
