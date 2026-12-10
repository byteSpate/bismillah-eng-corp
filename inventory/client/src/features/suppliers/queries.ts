import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SupplierFormInput } from '@shared/schemas/parties';
import type { DateRange } from '../ledger/use-date-range';
import { suppliersApi, type SupplierListParams, type SupplierPatch } from './api';

export const supplierKeys = {
  all: ['suppliers'] as const,
  list: (p: SupplierListParams) => ['suppliers', 'list', p] as const,
  one: (id: string) => ['suppliers', 'one', id] as const,
  ledger: (id: string, r: DateRange) => ['suppliers', 'ledger', id, r] as const,
};

export function useSuppliers(params: SupplierListParams) {
  return useQuery({ queryKey: supplierKeys.list(params), queryFn: () => suppliersApi.list(params), placeholderData: keepPreviousData });
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: supplierKeys.all });
}

export function useSaveSupplier() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: (save: { id: null; input: SupplierFormInput } | { id: string; input: SupplierPatch }) =>
      save.id === null ? suppliersApi.create(save.input) : suppliersApi.update(save.id, save.input),
    onSuccess,
  });
}

export function useImportSuppliers() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: ({ file, commit }: { file: File; commit: boolean }) => suppliersApi.importFile(file, commit),
    onSuccess: async (r) => {
      if (r.committed) await onSuccess();
    },
  });
}

export function useSupplier(id: string) {
  return useQuery({ queryKey: supplierKeys.one(id), queryFn: () => suppliersApi.get(id) });
}
export function useSupplierLedger(id: string, range: DateRange) {
  return useQuery({ queryKey: supplierKeys.ledger(id, range), queryFn: () => suppliersApi.ledger(id, range), placeholderData: keepPreviousData });
}
