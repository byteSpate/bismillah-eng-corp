import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateSupplierReturnFormInput, SettleSupplierReturnFormInput } from '@shared/schemas/supplier-returns';
import { supplierReturnsApi, type SettleKind, type SupplierReturnListParams } from './api';

export const supplierReturnKeys = {
  all: ['supplier-returns'] as const,
  list: (p: SupplierReturnListParams) => ['supplier-returns', 'list', p] as const,
  one: (id: string) => ['supplier-returns', 'one', id] as const,
};

export function useSupplierReturns(params: SupplierReturnListParams) {
  return useQuery({ queryKey: supplierReturnKeys.list(params), queryFn: () => supplierReturnsApi.list(params), placeholderData: keepPreviousData });
}
export function useSupplierReturn(id: string) {
  return useQuery({ queryKey: supplierReturnKeys.one(id), queryFn: () => supplierReturnsApi.get(id) });
}

/** A return moves stock, damage records and the supplier's balance, so all of those refresh. */
function useInvalidate() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([supplierReturnKeys.all, ['damages'], ['products'], ['suppliers'], ['payments']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
export function useCreateSupplierReturn() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ input, key }: { input: CreateSupplierReturnFormInput; key: string }) => supplierReturnsApi.create(input, key), onSuccess });
}
export function useSettleSupplierReturn() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: ({ id, kind, input, key }: { id: string; kind: SettleKind; input: SettleSupplierReturnFormInput; key: string }) => supplierReturnsApi.settle(id, kind, input, key),
    onSuccess,
  });
}
export function useVoidSupplierReturn() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => supplierReturnsApi.void(id, reason), onSuccess });
}
