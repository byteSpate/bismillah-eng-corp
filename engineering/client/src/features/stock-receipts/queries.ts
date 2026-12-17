import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateStockReceiptFormInput } from '@shared/schemas/stock-receipts';
import { stockReceiptsApi, type StockReceiptListParams } from './api';

export const stockReceiptKeys = {
  all: ['stock-receipts'] as const,
  list: (p: StockReceiptListParams) => ['stock-receipts', 'list', p] as const,
  one: (id: string) => ['stock-receipts', 'one', id] as const,
};

export function useStockReceipts(params: StockReceiptListParams, enabled = true) {
  return useQuery({ queryKey: stockReceiptKeys.list(params), queryFn: () => stockReceiptsApi.list(params), placeholderData: keepPreviousData, enabled });
}
export function useStockReceipt(id: string) {
  return useQuery({ queryKey: stockReceiptKeys.one(id), queryFn: () => stockReceiptsApi.get(id) });
}

/** A receipt or its void changes stock, so product lists and stock history refresh too. */
function useRefreshStock() {
  const queryClient = useQueryClient();
  return () => Promise.all([stockReceiptKeys.all, ['products'], ['categories'], ['vendor-orders']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
export function useCreateStockReceipt() {
  const onSuccess = useRefreshStock();
  return useMutation({
    mutationFn: ({ input, key }: { input: CreateStockReceiptFormInput; key: string }) => stockReceiptsApi.create(input, key),
    onSuccess,
  });
}
export function useVoidStockReceipt() {
  const onSuccess = useRefreshStock();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => stockReceiptsApi.void(id, reason), onSuccess });
}
