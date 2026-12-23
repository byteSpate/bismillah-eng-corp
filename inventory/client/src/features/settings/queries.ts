import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SettingKey, SettingValues } from '@shared/schemas/settings';
import { settingsApi, uploadLogo } from './api';

export const settingKeys = { one: (key: SettingKey) => ['settings', key] as const };

export function useSetting<K extends SettingKey>(key: K) {
  return useQuery({ queryKey: settingKeys.one(key), queryFn: () => settingsApi[key].get() });
}

export function useSaveSetting<K extends SettingKey>(key: K) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (value: SettingValues[K]) => settingsApi[key].put(value),
    onSuccess: (saved) => {
      queryClient.setQueryData(settingKeys.one(key), saved);
    },
  });
}

export function useUploadLogo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: uploadLogo,
    onSuccess: (saved) => {
      queryClient.setQueryData(settingKeys.one('company'), saved);
    },
  });
}
