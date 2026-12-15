import type { DamageState, DamageType } from '@shared/enums';
import { damageListItemSchema, damageViewSchema, type CreateDamageFormInput, type DamageListItem, type DamageView } from '@shared/schemas/damages';
import { api, type ListMeta } from '../../lib/http';

export interface DamageFilters {
  q: string;
  type: DamageType | undefined;
  state: DamageState | undefined;
  from: string | undefined;
  to: string | undefined;
}
export interface DamageListParams extends DamageFilters {
  page: number;
  limit: number;
}

/** Damage (trd.md §6.4 `/damages`). */
export const damagesApi = {
  list: (p: DamageListParams): Promise<{ rows: DamageListItem[]; meta: ListMeta }> => api.list('/damages', damageListItemSchema, { ...p }),
  get: (id: string): Promise<DamageView> => api.get(`/damages/${id}`, damageViewSchema),
  report: (input: CreateDamageFormInput, key: string): Promise<DamageView> => api.send('POST', '/damages', damageViewSchema, input, key),
  writeOff: (id: string, reason: string): Promise<DamageView> => api.send('POST', `/damages/${id}/write-off`, damageViewSchema, { reason }),
  restore: (id: string, note: string): Promise<DamageView> => api.send('POST', `/damages/${id}/restore`, damageViewSchema, { note }),
  reportPdf: (f: DamageFilters): Promise<void> => api.download('/damages/report.pdf', 'damage-report.pdf', { ...f }),
};
