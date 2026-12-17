import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateCustomerOrderFormInput } from '@shared/schemas/customer-orders';
import { customerOrdersApi, type CustomerOrderListParams } from './api';

export const customerOrderKeys = {
  all: ['customer-orders'] as const,
  list: (p: CustomerOrderListParams) => ['customer-orders', 'list', p] as const,
  one: (id: string) => ['customer-orders', 'one', id] as const,
};

export function useCustomerOrders(params: CustomerOrderListParams) {
  return useQuery({ queryKey: customerOrderKeys.list(params), queryFn: () => customerOrdersApi.list(params), placeholderData: keepPreviousData });
}
export function useCustomerOrder(id: string) {
  return useQuery({ queryKey: customerOrderKeys.one(id), queryFn: () => customerOrdersApi.get(id), enabled: id !== '' });
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: customerOrderKeys.all });
}
export function useCreateCustomerOrder() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: ({ input, key }: { input: CreateCustomerOrderFormInput; key: string }) => customerOrdersApi.create(input, key),
    onSuccess,
  });
}
export function useUpdateCustomerOrder() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: Partial<CreateCustomerOrderFormInput> }) => customerOrdersApi.update(id, input),
    onSuccess,
  });
}
export function useAttachToOrder() {
  const onSuccess = useRefresh();
  return useMutation({ mutationFn: ({ id, file }: { id: string; file: File }) => customerOrdersApi.attach(id, file), onSuccess });
}
