import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CustomerFormInput } from '@shared/schemas/parties';
import type { DateRange } from '../ledger/use-date-range';
import { customersApi, type CustomerListParams, type CustomerPatch } from './api';

export const customerKeys = {
  all: ['customers'] as const,
  list: (p: CustomerListParams) => ['customers', 'list', p] as const,
  one: (id: string) => ['customers', 'one', id] as const,
  ledger: (id: string, r: DateRange) => ['customers', 'ledger', id, r] as const,
};

export function useCustomers(params: CustomerListParams) {
  return useQuery({ queryKey: customerKeys.list(params), queryFn: () => customersApi.list(params), placeholderData: keepPreviousData });
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: customerKeys.all });
}

export function useSaveCustomer() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: (save: { id: null; input: CustomerFormInput } | { id: string; input: CustomerPatch }) =>
      save.id === null ? customersApi.create(save.input) : customersApi.update(save.id, save.input),
    onSuccess,
  });
}

export function useImportCustomers() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: ({ file, commit }: { file: File; commit: boolean }) => customersApi.importFile(file, commit),
    onSuccess: async (r) => {
      if (r.committed) await onSuccess();
    },
  });
}

export function useCustomer(id: string) {
  return useQuery({ queryKey: customerKeys.one(id), queryFn: () => customersApi.get(id) });
}
export function useCustomerLedger(id: string, range: DateRange) {
  return useQuery({ queryKey: customerKeys.ledger(id, range), queryFn: () => customersApi.ledger(id, range), placeholderData: keepPreviousData });
}
