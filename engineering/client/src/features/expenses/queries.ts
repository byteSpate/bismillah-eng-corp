import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ExpenseFormInput } from '@shared/schemas/expenses';
import { expensesApi, type ExpenseListParams } from './api';

export const expenseKeys = {
  all: ['expenses'] as const,
  categories: ['expenses', 'categories'] as const,
  list: (p: ExpenseListParams) => ['expenses', 'list', p] as const,
};

export function useCategories() {
  return useQuery({ queryKey: expenseKeys.categories, queryFn: expensesApi.categories });
}
export function useExpenses(params: ExpenseListParams) {
  return useQuery({
    queryKey: expenseKeys.list(params),
    queryFn: () => expensesApi.list(params),
    placeholderData: keepPreviousData,
  });
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: expenseKeys.all });
}
export function useAddCategory() {
  const onSuccess = useRefresh();
  return useMutation({ mutationFn: (name: string) => expensesApi.addCategory(name), onSuccess });
}
export function useUpdateCategory() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (v: { id: string; patch: { name?: string; isActive?: boolean } }) =>
      expensesApi.updateCategory(v.id, v.patch),
    onSuccess,
  });
}
export function useRecordExpense() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (v: { input: ExpenseFormInput; key: string }) => expensesApi.record(v.input, v.key),
    onSuccess,
  });
}
export function useVoidExpense() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (v: { id: string; reason: string }) => expensesApi.void(v.id, v.reason),
    onSuccess,
  });
}
