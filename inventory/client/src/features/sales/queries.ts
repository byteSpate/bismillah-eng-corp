import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateSaleFormInput } from '@shared/schemas/sales';
import { salesApi, type SaleListParams } from './api';

export const saleKeys = {
  all: ['sales'] as const,
  list: (p: SaleListParams) => ['sales', 'list', p] as const,
  one: (id: string) => ['sales', 'one', id] as const,
  today: ['sales', 'today'] as const,
  posConfig: ['sales', 'pos-config'] as const,
};

export function useSales(params: SaleListParams) {
  return useQuery({ queryKey: saleKeys.list(params), queryFn: () => salesApi.list(params), placeholderData: keepPreviousData });
}
export function useSale(id: string) {
  return useQuery({ queryKey: saleKeys.one(id), queryFn: () => salesApi.get(id) });
}
export function useTodaySummary() {
  return useQuery({ queryKey: saleKeys.today, queryFn: salesApi.todaySummary });
}
export function usePosConfig() {
  return useQuery({ queryKey: saleKeys.posConfig, queryFn: salesApi.posConfig, staleTime: 5 * 60_000 });
}

/** A sale moves stock, a customer's dues and the day's takings, so those refresh too. */
function useInvalidate() {
  const queryClient = useQueryClient();
  return () => Promise.all([saleKeys.all, ['products'], ['customers'], ['payments']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export function useCreateSale() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ input, key }: { input: CreateSaleFormInput; key: string }) => salesApi.create(input, key), onSuccess });
}
export function useVoidSale() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => salesApi.void(id, reason), onSuccess });
}
