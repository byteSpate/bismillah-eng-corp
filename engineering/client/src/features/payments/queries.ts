import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { paymentsApi, type PaymentListParams, type RecordPaymentInput } from './api';

export const paymentKeys = {
  all: ['payments'] as const,
  list: (p: PaymentListParams) => ['payments', 'list', p] as const,
  supplierDues: (supplierId: string) => ['payments', 'dues', supplierId] as const,
  customerDues: (customerId: string) => ['payments', 'customer-dues', customerId] as const,
  one: (id: string) => ['payments', 'one', id] as const,
};

export function usePayments(params: PaymentListParams) {
  return useQuery({ queryKey: paymentKeys.list(params), queryFn: () => paymentsApi.list(params), placeholderData: keepPreviousData });
}
/** What the supplier can be paid against; idle until a supplier is picked. */
export function useSupplierDues(supplierId: string) {
  return useQuery({ queryKey: paymentKeys.supplierDues(supplierId), queryFn: () => paymentsApi.supplierDues(supplierId), enabled: supplierId !== '' });
}
/** What the customer can pay against; idle until a customer is picked. */
export function useCustomerDues(customerId: string) {
  return useQuery({ queryKey: paymentKeys.customerDues(customerId), queryFn: () => paymentsApi.customerDues(customerId), enabled: customerId !== '' });
}
export function usePayment(id: string) {
  return useQuery({ queryKey: paymentKeys.one(id), queryFn: () => paymentsApi.get(id) });
}

/** A payment changes what invoices, bills, jobs and parties show as owed, so they refresh too. */
function useInvalidate() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [paymentKeys.all, ['eng-invoices'], ['bills'], ['customer-orders'], ['customers'], ['suppliers']].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}

export function useRecordPayment() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ input, key }: { input: RecordPaymentInput; key: string }) => paymentsApi.record(input, key), onSuccess });
}
export function useVoidPayment() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => paymentsApi.void(id, reason), onSuccess });
}
