import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateExchangeFormInput } from '@shared/schemas/exchanges';
import type { CreateRefundFormInput } from '@shared/schemas/refunds';
import { exchangesApi, refundsApi, type ExchangeListParams, type RefundListParams, type RefundMethod } from './api';

export const exchangeKeys = {
  all: ['exchanges'] as const,
  returnable: (q: string) => ['exchanges', 'returnable', q] as const,
  list: (p: ExchangeListParams) => ['exchanges', 'list', p] as const,
  one: (id: string) => ['exchanges', 'one', id] as const,
};
export const refundKeys = {
  all: ['refunds'] as const,
  list: (p: RefundListParams) => ['refunds', 'list', p] as const,
  one: (id: string) => ['refunds', 'one', id] as const,
};

export function useReturnable(q: string) {
  return useQuery({ queryKey: exchangeKeys.returnable(q), queryFn: () => exchangesApi.returnable(q), enabled: q.trim().length >= 3 });
}
export function useExchanges(params: ExchangeListParams) {
  return useQuery({ queryKey: exchangeKeys.list(params), queryFn: () => exchangesApi.list(params), placeholderData: keepPreviousData });
}
export function useExchange(id: string) {
  return useQuery({ queryKey: exchangeKeys.one(id), queryFn: () => exchangesApi.get(id) });
}
export function useRefunds(params: RefundListParams) {
  return useQuery({ queryKey: refundKeys.list(params), queryFn: () => refundsApi.list(params), placeholderData: keepPreviousData });
}
export function useRefund(id: string) {
  return useQuery({ queryKey: refundKeys.one(id), queryFn: () => refundsApi.get(id) });
}

/** Exchanges and refunds move stock, sales, damage, a customer's dues and credit, and payments. */
function useInvalidate() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [exchangeKeys.all, refundKeys.all, ['sales'], ['products'], ['customers'], ['payments'], ['damages']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}

export function useCreateExchange() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ input, key }: { input: CreateExchangeFormInput; key: string }) => exchangesApi.create(input, key), onSuccess });
}
export function useVoidExchange() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => exchangesApi.void(id, reason), onSuccess });
}
export function useRequestRefund() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ input, key }: { input: CreateRefundFormInput; key: string }) => refundsApi.request(input, key), onSuccess });
}
export function useApproveRefund() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: ({ id, method, reference }: { id: string; method: RefundMethod; reference: string | null }) => refundsApi.approve(id, { method, reference }),
    onSuccess,
  });
}
export function useRejectRefund() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ id, note }: { id: string; note: string }) => refundsApi.reject(id, note), onSuccess });
}
