import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LeaveRequestInput, UpdateLeaveTypeInput } from '@shared/schemas/leave';
import { leaveApi, type LeaveListParams, type PreviewParams } from './api';

export const leaveKeys = {
  all: ['leave'] as const,
  types: ['leave', 'types'] as const,
  myBalances: ['leave', 'balances', 'me'] as const,
  preview: (p: PreviewParams) => ['leave', 'preview', p] as const,
  list: (p: LeaveListParams) => ['leave', 'list', p] as const,
  calendar: (month: string) => ['leave', 'calendar', month] as const,
};

export function useLeaveTypes() {
  return useQuery({ queryKey: leaveKeys.types, queryFn: leaveApi.types });
}
export function useMyBalances() {
  return useQuery({ queryKey: leaveKeys.myBalances, queryFn: leaveApi.myBalances });
}
export function usePreview(p: PreviewParams | null) {
  return useQuery({
    queryKey: leaveKeys.preview(
      p ?? {
        leaveTypeId: '',
        startDate: '',
        endDate: '',
        startSession: 'FIRST_HALF',
        endSession: 'SECOND_HALF',
      },
    ),
    queryFn: () => (p ? leaveApi.preview(p) : Promise.reject(new Error('no preview'))),
    enabled: p !== null,
    retry: false,
  });
}
export function useLeaveList(p: LeaveListParams) {
  return useQuery({
    queryKey: leaveKeys.list(p),
    queryFn: () => leaveApi.list(p),
    placeholderData: keepPreviousData,
  });
}
export function useLeaveCalendar(month: string) {
  return useQuery({ queryKey: leaveKeys.calendar(month), queryFn: () => leaveApi.calendar(month) });
}

/** Leave changes balances and the attendance days too. */
function useInvalidate() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['attendance'] });
    return queryClient.invalidateQueries({ queryKey: leaveKeys.all });
  };
}
export function useApplyLeave() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: (input: LeaveRequestInput) => leaveApi.apply(input), onSuccess });
}
export function useDecideLeave() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: (
      v:
        | { id: string; action: 'approve' }
        | { id: string; action: 'reject'; note: string }
        | { id: string; action: 'cancel' },
    ) =>
      v.action === 'approve'
        ? leaveApi.approve(v.id)
        : v.action === 'reject'
          ? leaveApi.reject(v.id, v.note)
          : leaveApi.cancel(v.id),
    onSuccess,
  });
}
export function useUpdateLeaveType() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: (v: { id: string; input: UpdateLeaveTypeInput }) => leaveApi.updateType(v.id, v.input),
    onSuccess,
  });
}
