import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CustomerFormInput } from '@shared/schemas/parties';
import { customersApi, type CustomerListParams, type CustomerPatch } from './api';

export const customerKeys = {
  all: ['customers'] as const,
  list: (p: CustomerListParams) => ['customers', 'list', p] as const,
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
