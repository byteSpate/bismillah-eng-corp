import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreatePaymentFormInput, CreateReceiptFormInput } from '@shared/schemas/payments';
import { paymentsApi, type PaymentListParams, type ReceiptListParams } from './api';

export const paymentKeys = {
  all: ['payments'] as const,
  list: (p: PaymentListParams) => ['payments', 'list', p] as const,
  dues: (supplierId: string) => ['payments', 'dues', supplierId] as const,
  receipts: (p: ReceiptListParams) => ['payments', 'receipts', p] as const,
  customerDues: (customerId: string) => ['payments', 'customer-dues', customerId] as const,
  one: (id: string) => ['payments', 'one', id] as const,
};

export function usePayments(params: PaymentListParams) {
  return useQuery({ queryKey: paymentKeys.list(params), queryFn: () => paymentsApi.list(params), placeholderData: keepPreviousData });
}
/** What the supplier can be paid against; idle until a supplier is picked. */
export function useSupplierDues(supplierId: string) {
  return useQuery({ queryKey: paymentKeys.dues(supplierId), queryFn: () => paymentsApi.dues(supplierId), enabled: supplierId !== '' });
}
export function useReceipts(params: ReceiptListParams) {
  return useQuery({ queryKey: paymentKeys.receipts(params), queryFn: () => paymentsApi.receipts(params), placeholderData: keepPreviousData });
}
/** What the customer can pay against; idle until a customer is picked. */
export function useCustomerDues(customerId: string) {
  return useQuery({ queryKey: paymentKeys.customerDues(customerId), queryFn: () => paymentsApi.customerDues(customerId), enabled: customerId !== '' });
}
export function usePayment(id: string) {
  return useQuery({ queryKey: paymentKeys.one(id), queryFn: () => paymentsApi.get(id) });
}

/** A payment changes what documents and parties show as owed, so they refresh too. */
function useInvalidate() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([paymentKeys.all, ['purchases'], ['suppliers'], ['sales'], ['customers']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export function useCreatePayment() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ input, key }: { input: CreatePaymentFormInput; key: string }) => paymentsApi.create(input, key), onSuccess });
}
export function useVoidPayment() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => paymentsApi.void(id, reason), onSuccess });
}
export function useReceive() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ input, key }: { input: CreateReceiptFormInput; key: string }) => paymentsApi.receive(input, key), onSuccess });
}
