import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateDamageFormInput } from '@shared/schemas/damages';
import { damagesApi, type DamageListParams } from './api';

export const damageKeys = {
  all: ['damages'] as const,
  list: (p: DamageListParams) => ['damages', 'list', p] as const,
  one: (id: string) => ['damages', 'one', id] as const,
};

export function useDamages(params: DamageListParams) {
  return useQuery({ queryKey: damageKeys.list(params), queryFn: () => damagesApi.list(params), placeholderData: keepPreviousData });
}
export function useDamage(id: string) {
  return useQuery({ queryKey: damageKeys.one(id), queryFn: () => damagesApi.get(id) });
}

/** Damage moves stock, so damage, product lists and stock history refresh too. */
function useInvalidate() {
  const queryClient = useQueryClient();
  return () => Promise.all([damageKeys.all, ['products']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
export function useReportDamage() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ input, key }: { input: CreateDamageFormInput; key: string }) => damagesApi.report(input, key), onSuccess });
}
export function useWriteOffDamage() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => damagesApi.writeOff(id, reason), onSuccess });
}
export function useRestoreDamage() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: ({ id, note }: { id: string; note: string }) => damagesApi.restore(id, note), onSuccess });
}
