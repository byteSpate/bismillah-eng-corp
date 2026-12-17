import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateChallanFormInput } from '@shared/schemas/challans';
import { challansApi, type ChallanListParams } from './api';

export const challanKeys = {
  all: ['challans'] as const,
  list: (p: ChallanListParams) => ['challans', 'list', p] as const,
  one: (id: string) => ['challans', 'one', id] as const,
};

export function useChallans(params: ChallanListParams, enabled = true) {
  return useQuery({ queryKey: challanKeys.list(params), queryFn: () => challansApi.list(params), placeholderData: keepPreviousData, enabled });
}
export function useChallan(id: string) {
  return useQuery({ queryKey: challanKeys.one(id), queryFn: () => challansApi.get(id) });
}

/** A challan or its void moves stock and the order's delivered quantities. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () => Promise.all([challanKeys.all, ['customer-orders'], ['products']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
export function useCreateChallan() {
  const onSuccess = useRefresh();
  return useMutation({ mutationFn: ({ input, key }: { input: CreateChallanFormInput; key: string }) => challansApi.create(input, key), onSuccess });
}
export function useVoidChallan() {
  const onSuccess = useRefresh();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => challansApi.void(id, reason), onSuccess });
}
