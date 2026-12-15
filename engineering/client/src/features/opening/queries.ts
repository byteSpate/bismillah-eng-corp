import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OpeningChangeFormInput, OpeningLineFormInput } from '@shared/schemas/opening';
import { openingApi, type OpeningLineParams } from './api';

export const openingKeys = {
  all: ['opening'] as const,
  view: ['opening', 'view'] as const,
  lines: (p: OpeningLineParams) => ['opening', 'lines', p] as const,
};

/** `enabled` false for anyone without `opening.manage`: the route is Admin only. */
export function useOpening(enabled = true) {
  return useQuery({ queryKey: openingKeys.view, queryFn: openingApi.get, enabled });
}
export function useOpeningLines(params: OpeningLineParams) {
  return useQuery({ queryKey: openingKeys.lines(params), queryFn: () => openingApi.lines(params), placeholderData: keepPreviousData });
}

/** Opening changes move stock and balances, so products, customers and suppliers refresh too. */
function useInvalidate() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [openingKeys.all, ['products'], ['customers'], ['suppliers']].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}

export function useSetOpeningDate() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: openingApi.setDate, onSuccess });
}
export function usePutOpeningLines() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: (lines: OpeningLineFormInput[]) => openingApi.putLines(lines), onSuccess });
}
export function useLockOpening() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: openingApi.lock, onSuccess });
}
export function useOpeningChange() {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: (input: OpeningChangeFormInput) => openingApi.change(input), onSuccess });
}
export function useImportOpening() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: ({ file, commit }: { file: File; commit: boolean }) => openingApi.importFile(file, commit),
    onSuccess: async (r) => {
      if (r.committed) await onSuccess();
    },
  });
}
