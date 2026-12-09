import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { auditApi, type AuditListParams } from './api';

export function useAuditLog(params: AuditListParams) {
  return useQuery({
    queryKey: ['audit-logs', params],
    queryFn: () => auditApi.list(params),
    placeholderData: keepPreviousData,
  });
}
