import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateBillFormInput } from '@shared/schemas/bills';
import { billsApi, type BillListParams } from './api';

export const billKeys = {
  all: ['bills'] as const,
  list: (p: BillListParams) => ['bills', 'list', p] as const,
  one: (id: string) => ['bills', 'one', id] as const,
};

export function useBills(params: BillListParams, enabled = true) {
  return useQuery({ queryKey: billKeys.list(params), queryFn: () => billsApi.list(params), placeholderData: keepPreviousData, enabled });
}
export function useBill(id: string) {
  return useQuery({ queryKey: billKeys.one(id), queryFn: () => billsApi.get(id) });
}

/** A bill or its void moves the PO issued's billed quantities and the supplier's balance. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () => Promise.all([billKeys.all, ['vendor-orders'], ['suppliers'], ['ledger']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
export function useCreateBill() {
  const onSuccess = useRefresh();
  return useMutation({ mutationFn: ({ input, key }: { input: CreateBillFormInput; key: string }) => billsApi.create(input, key), onSuccess });
}
export function useVoidBill() {
  const onSuccess = useRefresh();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => billsApi.void(id, reason), onSuccess });
}
export function useAttachToBill() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: ({ id, file }: { id: string; file: File }) => billsApi.attach(id, file), onSuccess: () => queryClient.invalidateQueries({ queryKey: billKeys.all }) });
}
