import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EmployeeFormInput } from '@shared/schemas/employees';
import { employeesApi, type EmployeeListParams, type EmployeePatch } from './api';

export const employeeKeys = {
  all: ['employees'] as const,
  list: (p: EmployeeListParams) => ['employees', 'list', p] as const,
};

export function useEmployees(params: EmployeeListParams) {
  return useQuery({ queryKey: employeeKeys.list(params), queryFn: () => employeesApi.list(params), placeholderData: keepPreviousData });
}

export function useSaveEmployee() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (save: { id: null; input: EmployeeFormInput } | { id: string; input: EmployeePatch }) =>
      save.id === null ? employeesApi.create(save.input) : employeesApi.update(save.id, save.input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: employeeKeys.all }),
  });
}
