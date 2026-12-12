import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateStockAdjustmentFormInput } from '@shared/schemas/adjustments';
import { stockAdjustmentsApi, type StockAdjustmentListParams } from './api';

export const stockAdjustmentKeys = {
  all: ['stock-adjustments'] as const,
  list: (p: StockAdjustmentListParams) => ['stock-adjustments', 'list', p] as const,
  one: (id: string) => ['stock-adjustments', 'one', id] as const,
};

export function useStockAdjustments(params: StockAdjustmentListParams) {
  return useQuery({ queryKey: stockAdjustmentKeys.list(params), queryFn: () => stockAdjustmentsApi.list(params), placeholderData: keepPreviousData });
}
export function useStockAdjustment(id: string) {
  return useQuery({ queryKey: stockAdjustmentKeys.one(id), queryFn: () => stockAdjustmentsApi.get(id) });
}

/** A count changes stock, so product lists and stock history refresh too. */
export function useCreateStockAdjustment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, key }: { input: CreateStockAdjustmentFormInput; key: string }) => stockAdjustmentsApi.create(input, key),
    onSuccess: () => Promise.all([stockAdjustmentKeys.all, ['products'], ['categories']].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}
