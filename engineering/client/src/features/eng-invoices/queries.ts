import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateEngInvoiceFormInput } from '@shared/schemas/eng-invoices';
import { engInvoicesApi, type EngInvoiceListParams } from './api';

export const engInvoiceKeys = {
  all: ['eng-invoices'] as const,
  list: (p: EngInvoiceListParams) => ['eng-invoices', 'list', p] as const,
  one: (id: string) => ['eng-invoices', 'one', id] as const,
};

export function useEngInvoices(params: EngInvoiceListParams, enabled = true) {
  return useQuery({ queryKey: engInvoiceKeys.list(params), queryFn: () => engInvoicesApi.list(params), placeholderData: keepPreviousData, enabled });
}
export function useEngInvoice(id: string) {
  return useQuery({ queryKey: engInvoiceKeys.one(id), queryFn: () => engInvoicesApi.get(id) });
}

/** An invoice or its void moves the order's state, its challans and the customer's balance. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () => Promise.all([engInvoiceKeys.all, ['customer-orders'], ['challans'], ['customers'], ['ledger']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
export function useCreateEngInvoice() {
  const onSuccess = useRefresh();
  return useMutation({ mutationFn: ({ input, key }: { input: CreateEngInvoiceFormInput; key: string }) => engInvoicesApi.create(input, key), onSuccess });
}
export function useVoidEngInvoice() {
  const onSuccess = useRefresh();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => engInvoicesApi.void(id, reason), onSuccess });
}
