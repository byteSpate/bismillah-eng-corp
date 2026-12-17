import type { VendorOrderState } from '@shared/enums';
import {
  vendorOrderListItemSchema,
  vendorOrderViewSchema,
  type CreateVendorOrderFormInput,
  type VendorOrderListItem,
  type VendorOrderView,
} from '@shared/schemas/vendor-orders';
import { api, type ListMeta } from '../../lib/http';

export interface VendorOrderListParams {
  page: number;
  limit: number;
  q: string;
  supplierId?: string;
  orderId?: string;
  state?: VendorOrderState;
}

/** PO issued (trd.md §6.4 `/vendor-orders`). */
export const vendorOrdersApi = {
  list: (p: VendorOrderListParams): Promise<{ rows: VendorOrderListItem[]; meta: ListMeta }> => api.list('/vendor-orders', vendorOrderListItemSchema, { ...p }),
  get: (id: string): Promise<VendorOrderView> => api.get(`/vendor-orders/${id}`, vendorOrderViewSchema),
  create: (input: CreateVendorOrderFormInput, key: string): Promise<VendorOrderView> => api.send('POST', '/vendor-orders', vendorOrderViewSchema, input, key),
  update: (id: string, input: CreateVendorOrderFormInput): Promise<VendorOrderView> => api.send('PATCH', `/vendor-orders/${id}`, vendorOrderViewSchema, input),
  issue: (id: string): Promise<VendorOrderView> => api.send('POST', `/vendor-orders/${id}/issue`, vendorOrderViewSchema, {}),
  cancel: (id: string, reason: string): Promise<VendorOrderView> => api.send('POST', `/vendor-orders/${id}/cancel`, vendorOrderViewSchema, { reason }),
  pdf: (id: string, poNo: string): Promise<void> => api.download(`/vendor-orders/${id}/pdf`, `${poNo}.pdf`),
};
