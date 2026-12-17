import type { AssetStatus, AssetType } from '@shared/enums';
import {
  assetListItemSchema,
  assetViewSchema,
  type AssetFormInput,
  type AssetListItem,
  type AssetView,
  type AssignAssetFormInput,
  type ReturnAssetFormInput,
} from '@shared/schemas/assets';
import { importResultSchema, type ImportResult } from '@shared/schemas/common';
import { api, type ListMeta } from '../../lib/http';

export interface AssetListParams {
  page: number;
  limit: number;
  q: string;
  type: AssetType | undefined;
  status: AssetStatus | undefined;
  holderId: string | undefined;
}
export type AssetPatch = Partial<AssetFormInput> & { status?: 'IN_STORE' | 'IN_REPAIR' | 'SOLD' | 'LOST' };

export const assetsApi = {
  get: (id: string): Promise<AssetView> => api.get(`/assets/${id}`, assetViewSchema),
  list: (p: AssetListParams): Promise<{ rows: AssetListItem[]; meta: ListMeta }> =>
    api.list('/assets', assetListItemSchema, { page: p.page, limit: p.limit, q: p.q, type: p.type, status: p.status, holderId: p.holderId }),
  create: (input: AssetFormInput): Promise<AssetView> => api.send('POST', '/assets', assetViewSchema, input),
  update: (id: string, input: AssetPatch): Promise<AssetView> => api.send('PATCH', `/assets/${id}`, assetViewSchema, input),
  assign: (id: string, input: AssignAssetFormInput): Promise<AssetView> => api.send('POST', `/assets/${id}/assign`, assetViewSchema, input),
  giveBack: (id: string, input: ReturnAssetFormInput): Promise<AssetView> => api.send('POST', `/assets/${id}/return`, assetViewSchema, input),
  importFile: (file: File, commit: boolean): Promise<ImportResult> => api.upload('/assets/import', importResultSchema, file, commit ? { commit: 'true' } : undefined),
  exportFile: (): Promise<void> => api.download('/assets/export', 'assets.xlsx'),
  template: (): Promise<void> => api.download('/assets/export', 'assets-template.xlsx', { template: 'true' }),
};
