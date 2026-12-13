import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreatePurchaseFormInput, ReceiptFormInput } from '@shared/schemas/purchases';
import { purchasesApi, type PendingParams, type PurchaseListParams } from './api';

export const purchaseKeys = {
  all: ['purchases'] as const,
  list: (p: PurchaseListParams) => ['purchases', 'list', p] as const,
  pending: (p: PendingParams) => ['purchases', 'pending', p] as const,
  one: (id: string) => ['purchases', 'one', id] as const,
};

export function usePurchases(params: PurchaseListParams) {
  return useQuery({ queryKey: purchaseKeys.list(params), queryFn: () => purchasesApi.list(params), placeholderData: keepPreviousData });
}
export function usePendingItems(params: PendingParams) {
  return useQuery({ queryKey: purchaseKeys.pending(params), queryFn: () => purchasesApi.pending(params), placeholderData: keepPreviousData });
}
export function usePurchase(id: string) {
  return useQuery({ queryKey: purchaseKeys.one(id), queryFn: () => purchasesApi.get(id) });
}

/** A purchase moves stock and what we owe, so products and suppliers refresh too. */
function useInvalidate() {
  const queryClient = useQueryClient();
  return () => Promise.all([purchaseKeys.all, ['products'], ['suppliers']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export function useCreatePurchase() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ input, key }: { input: CreatePurchaseFormInput; key: string }) => purchasesApi.create(input, key), onSuccess });
}
export function useReceivePurchase() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: ({ id, input, key }: { id: string; input: ReceiptFormInput; key: string }) => purchasesApi.receive(id, input, key),
    onSuccess,
  });
}
export function useVoidPurchase() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => purchasesApi.void(id, reason), onSuccess });
}
