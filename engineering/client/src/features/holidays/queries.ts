import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { HolidayFormInput } from '@shared/schemas/holidays';
import { holidaysApi } from './api';

export const holidayKeys = { all: ['holidays'] as const, year: (y: number) => ['holidays', y] as const };

export function useHolidays(year: number) {
  return useQuery({ queryKey: holidayKeys.year(year), queryFn: () => holidaysApi.list(year) });
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: holidayKeys.all });
}
export function useSaveHoliday() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: (save: { id: string | null; input: HolidayFormInput }) => (save.id === null ? holidaysApi.create(save.input) : holidaysApi.update(save.id, save.input)),
    onSuccess,
  });
}
export function useRemoveHoliday() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: (id: string) => holidaysApi.remove(id), onSuccess });
}
