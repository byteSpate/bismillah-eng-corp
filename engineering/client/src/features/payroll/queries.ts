import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MarkPaidInput, RunView, SalaryStructureFormInput } from '@shared/schemas/payroll';
import { payrollApi } from './api';

export const payrollKeys = {
  all: ['payroll'] as const,
  structures: ['payroll', 'structures'] as const,
  runs: ['payroll', 'runs'] as const,
  run: (id: string) => ['payroll', 'run', id] as const,
};

export function useStructures() {
  return useQuery({ queryKey: payrollKeys.structures, queryFn: payrollApi.structures });
}
export function useRuns() {
  return useQuery({ queryKey: payrollKeys.runs, queryFn: payrollApi.runs });
}
export function useRun(id: string) {
  return useQuery({ queryKey: payrollKeys.run(id), queryFn: () => payrollApi.run(id) });
}

export function useSaveStructure() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: { employeeId: string; input: SalaryStructureFormInput }) =>
      payrollApi.saveStructure(v.employeeId, v.input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: payrollKeys.structures }),
  });
}

/** Every run action answers with the run: keep it, and refresh the months list. */
function useRunAction<V>(fn: (v: V) => Promise<RunView>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (run) => {
      queryClient.setQueryData(payrollKeys.run(run.id), run);
      void queryClient.invalidateQueries({ queryKey: payrollKeys.runs });
    },
  });
}
export const useOpenRun = () => useRunAction((month: string) => payrollApi.open(month));
export const useRegenerate = () => useRunAction((id: string) => payrollApi.regenerate(id));
export const useApproveRun = () => useRunAction((id: string) => payrollApi.approve(id));
export const useMarkPaid = () =>
  useRunAction((v: { id: string; input: MarkPaidInput }) => payrollApi.markPaid(v.id, v.input));
export const useAdjustLine = () =>
  useRunAction((v: { id: string; employeeId: string; adjustment: string; note: string }) =>
    payrollApi.adjust(v.id, v.employeeId, v.adjustment, v.note),
  );
