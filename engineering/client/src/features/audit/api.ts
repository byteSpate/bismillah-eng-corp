import { auditLogViewSchema, type AuditLogView } from '@shared/schemas/audit';
import { api, type ListMeta } from '../../lib/http';

export interface AuditListParams {
  page: number;
  limit: number;
  entity: string | undefined;
}

export const auditApi = {
  list: (p: AuditListParams): Promise<{ rows: AuditLogView[]; meta: ListMeta }> =>
    api.list('/audit-logs', auditLogViewSchema, { page: p.page, limit: p.limit, entity: p.entity }),
};
