import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreatePaymentFormInput } from '@shared/schemas/payments';
import { paymentsApi, type PaymentListParams } from './api';

export const paymentKeys = {
  all: ['payments'] as const,
  list: (p: PaymentListParams) => ['payments', 'list', p] as const,
  dues: (supplierId: string) => ['payments', 'dues', supplierId] as const,
  one: (id: string) => ['payments', 'one', id] as const,
};

export function usePayments(params: PaymentListParams) {
  return useQuery({ queryKey: paymentKeys.list(params), queryFn: () => paymentsApi.list(params), placeholderData: keepPreviousData });
}
/** What the supplier can be paid against; idle until a supplier is picked. */
export function useSupplierDues(supplierId: string) {
  return useQuery({ queryKey: paymentKeys.dues(supplierId), queryFn: () => paymentsApi.dues(supplierId), enabled: supplierId !== '' });
}
export function usePayment(id: string) {
  return useQuery({ queryKey: paymentKeys.one(id), queryFn: () => paymentsApi.get(id) });
}

/** A payment changes what purchases and suppliers show as owed, so they refresh too. */
function useInvalidate() {
  const queryClient = useQueryClient();
  return () => Promise.all([paymentKeys.all, ['purchases'], ['suppliers']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export function useCreatePayment() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ input, key }: { input: CreatePaymentFormInput; key: string }) => paymentsApi.create(input, key), onSuccess });
}
export function useVoidPayment() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => paymentsApi.void(id, reason), onSuccess });
}
