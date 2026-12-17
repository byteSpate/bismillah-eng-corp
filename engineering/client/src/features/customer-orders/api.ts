import type { OrderKind, OrderState } from '@shared/enums';
import {
  customerOrderListItemSchema,
  customerOrderViewSchema,
  type CreateCustomerOrderFormInput,
  type CustomerOrderListItem,
  type CustomerOrderView,
} from '@shared/schemas/customer-orders';
import { api, type ListMeta } from '../../lib/http';

export interface CustomerOrderListParams {
  page: number;
  limit: number;
  q: string;
  state?: OrderState;
  kind?: OrderKind;
}

/** PO received and direct jobs (trd.md §6.4 `/customer-orders`). */
export const customerOrdersApi = {
  list: (p: CustomerOrderListParams): Promise<{ rows: CustomerOrderListItem[]; meta: ListMeta }> =>
    api.list('/customer-orders', customerOrderListItemSchema, { ...p }),
  get: (id: string): Promise<CustomerOrderView> => api.get(`/customer-orders/${id}`, customerOrderViewSchema),
  create: (input: CreateCustomerOrderFormInput, key: string): Promise<CustomerOrderView> =>
    api.send('POST', '/customer-orders', customerOrderViewSchema, input, key),
  update: (id: string, input: Partial<CreateCustomerOrderFormInput>): Promise<CustomerOrderView> =>
    api.send('PATCH', `/customer-orders/${id}`, customerOrderViewSchema, input),
  attach: (id: string, file: File): Promise<CustomerOrderView> => api.upload(`/customer-orders/${id}/attachments`, customerOrderViewSchema, file),
  pdf: (id: string, orderNo: string): Promise<void> => api.download(`/customer-orders/${id}/pdf`, `${orderNo}.pdf`),
  file: (fileId: string, name: string): Promise<void> => api.download(`/files/${fileId}`, name),
};
