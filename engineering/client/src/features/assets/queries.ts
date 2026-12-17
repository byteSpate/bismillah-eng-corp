import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AssetFormInput, AssignAssetFormInput, ReturnAssetFormInput } from '@shared/schemas/assets';
import { employeeKeys } from '../employees/queries';
import { assetsApi, type AssetListParams, type AssetPatch } from './api';

export const assetKeys = {
  all: ['assets'] as const,
  list: (p: AssetListParams) => ['assets', 'list', p] as const,
  one: (id: string) => ['assets', 'one', id] as const,
};

export function useAssets(params: AssetListParams) {
  return useQuery({ queryKey: assetKeys.list(params), queryFn: () => assetsApi.list(params), placeholderData: keepPreviousData });
}
export function useAsset(id: string) {
  return useQuery({ queryKey: assetKeys.one(id), queryFn: () => assetsApi.get(id) });
}

/** Asset changes also change who holds what on the employees list. */
function useInvalidate() {
  const queryClient = useQueryClient();
  return () => Promise.all([queryClient.invalidateQueries({ queryKey: assetKeys.all }), queryClient.invalidateQueries({ queryKey: employeeKeys.all })]);
}

export function useSaveAsset() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: (save: { id: null; input: AssetFormInput } | { id: string; input: AssetPatch }) =>
      save.id === null ? assetsApi.create(save.input) : assetsApi.update(save.id, save.input),
    onSuccess,
  });
}
export function useAssignAsset(id: string) {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: (input: AssignAssetFormInput) => assetsApi.assign(id, input), onSuccess });
}
export function useReturnAsset(id: string) {
  const onSuccess = useInvalidate();
  return useMutation({ mutationFn: (input: ReturnAssetFormInput) => assetsApi.giveBack(id, input), onSuccess });
}
export function useImportAssets() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: ({ file, commit }: { file: File; commit: boolean }) => assetsApi.importFile(file, commit),
    onSuccess: async (r) => {
      if (r.committed) await onSuccess();
    },
  });
}
