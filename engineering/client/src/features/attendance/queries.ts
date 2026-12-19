import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CorrectAttendanceInput, CreateAttendanceInput } from '@shared/schemas/attendance';
import { attendanceApi, type AttendanceListParams } from './api';

export const attendanceKeys = {
  all: ['attendance'] as const,
  today: ['attendance', 'today'] as const,
  list: (p: AttendanceListParams) => ['attendance', 'list', p] as const,
  report: (month: string) => ['attendance', 'report', month] as const,
};

export function useToday() {
  return useQuery({ queryKey: attendanceKeys.today, queryFn: attendanceApi.today });
}
export function useAttendanceList(p: AttendanceListParams) {
  return useQuery({
    queryKey: attendanceKeys.list(p),
    queryFn: () => attendanceApi.list(p),
    placeholderData: keepPreviousData,
  });
}
export function useAttendanceReport(month: string) {
  return useQuery({ queryKey: attendanceKeys.report(month), queryFn: () => attendanceApi.report(month) });
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: attendanceKeys.all });
}
export function usePunch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (kind: 'in' | 'out') => (kind === 'in' ? attendanceApi.checkIn() : attendanceApi.checkOut()),
    onSuccess: (today) => {
      queryClient.setQueryData(attendanceKeys.today, today);
      void queryClient.invalidateQueries({ queryKey: ['attendance', 'list'] });
    },
  });
}
export function useApprove() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: (id: string) => attendanceApi.approve(id), onSuccess });
}
export function useReject() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: (v: { id: string; note: string }) => attendanceApi.reject(v.id, v.note),
    onSuccess,
  });
}
export function useApproveBulk() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: (ids: string[]) => attendanceApi.approveBulk(ids), onSuccess });
}
export function useSaveDay() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: (
      v: { id: string; input: CorrectAttendanceInput } | { id: null; input: CreateAttendanceInput },
    ) => (v.id === null ? attendanceApi.create(v.input) : attendanceApi.correct(v.id, v.input)),
    onSuccess,
  });
}
