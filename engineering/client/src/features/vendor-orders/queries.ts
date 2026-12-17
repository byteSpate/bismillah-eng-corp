import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateVendorOrderFormInput } from '@shared/schemas/vendor-orders';
import { vendorOrdersApi, type VendorOrderListParams } from './api';

export const vendorOrderKeys = {
  all: ['vendor-orders'] as const,
  list: (p: VendorOrderListParams) => ['vendor-orders', 'list', p] as const,
  one: (id: string) => ['vendor-orders', 'one', id] as const,
};

export function useVendorOrders(params: VendorOrderListParams, enabled = true) {
  return useQuery({ queryKey: vendorOrderKeys.list(params), queryFn: () => vendorOrdersApi.list(params), placeholderData: keepPreviousData, enabled });
}
export function useVendorOrder(id: string) {
  return useQuery({ queryKey: vendorOrderKeys.one(id), queryFn: () => vendorOrdersApi.get(id), enabled: id !== '' });
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: vendorOrderKeys.all });
}
export function useCreateVendorOrder() {
  const onSuccess = useRefresh();
  return useMutation({ mutationFn: ({ input, key }: { input: CreateVendorOrderFormInput; key: string }) => vendorOrdersApi.create(input, key), onSuccess });
}
export function useUpdateVendorOrder() {
  const onSuccess = useRefresh();
  return useMutation({ mutationFn: ({ id, input }: { id: string; input: CreateVendorOrderFormInput }) => vendorOrdersApi.update(id, input), onSuccess });
}
export function useIssueVendorOrder() {
  const onSuccess = useRefresh();
  return useMutation({ mutationFn: (id: string) => vendorOrdersApi.issue(id), onSuccess });
}
export function useCancelVendorOrder() {
  const onSuccess = useRefresh();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => vendorOrdersApi.cancel(id, reason), onSuccess });
}
