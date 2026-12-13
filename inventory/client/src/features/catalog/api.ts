import { z } from 'zod';
import {
  categoryViewSchema,
  productImportResultSchema,
  productLookupRowSchema,
  productViewSchema,
  unitViewSchema,
  type CategoryInput,
  type CategoryView,
  type ProductFormInput,
  type ProductImportResult,
  type ProductLookupRow,
  type ProductView,
  type UnitInput,
  type UnitView,
  type UpdateCategoryInput,
  type UpdateUnitInput,
} from '@shared/schemas/catalog';
import type { PriceTier, StockMovementType } from '@shared/enums';
import { movementViewSchema, type MovementView } from '@shared/schemas/stock';
import { api, type ListMeta } from '../../lib/http';

export interface ProductListParams {
  page: number;
  limit: number;
  q: string;
  categoryId: string | undefined;
  lowStock: boolean;
  active: 'true' | 'false' | undefined;
}
/** The API takes decimal strings, the same as the form holds. */
export type ProductBody = ProductFormInput;
export type ProductPatch = Partial<ProductFormInput> & { isActive?: boolean };

export interface MovementParams {
  page: number;
  limit: number;
  type: StockMovementType | undefined;
  from: string | undefined;
  to: string | undefined;
}

export const catalogApi = {
  product: (id: string): Promise<ProductView> => api.get(`/products/${id}`, productViewSchema),
  movements: (id: string, p: MovementParams): Promise<{ rows: MovementView[]; meta: ListMeta }> =>
    api.list(`/products/${id}/movements`, movementViewSchema, { page: p.page, limit: p.limit, type: p.type, from: p.from, to: p.to }),
  categories: (): Promise<CategoryView[]> => api.get('/categories', z.array(categoryViewSchema)),
  createCategory: (input: CategoryInput): Promise<CategoryView> =>
    api.send('POST', '/categories', categoryViewSchema, input),
  updateCategory: (id: string, input: UpdateCategoryInput): Promise<CategoryView> =>
    api.send('PATCH', `/categories/${id}`, categoryViewSchema, input),
  deleteCategory: (id: string): Promise<void> => api.sendNoContent('DELETE', `/categories/${id}`),

  units: (): Promise<UnitView[]> => api.get('/units', z.array(unitViewSchema)),
  createUnit: (input: UnitInput): Promise<UnitView> => api.send('POST', '/units', unitViewSchema, input),
  updateUnit: (id: string, input: UpdateUnitInput): Promise<UnitView> =>
    api.send('PATCH', `/units/${id}`, unitViewSchema, input),
  deleteUnit: (id: string): Promise<void> => api.sendNoContent('DELETE', `/units/${id}`),

  products: (p: ProductListParams): Promise<{ rows: ProductView[]; meta: ListMeta }> =>
    api.list('/products', productViewSchema, {
      page: p.page,
      limit: p.limit,
      q: p.q,
      categoryId: p.categoryId,
      lowStock: p.lowStock ? 'true' : undefined,
      active: p.active,
    }),
  lookup: (q: string, tier: PriceTier): Promise<ProductLookupRow[]> =>
    api.get('/products/lookup', z.array(productLookupRowSchema), { q, tier }),
  createProduct: (input: ProductBody): Promise<ProductView> =>
    api.send('POST', '/products', productViewSchema, input),
  updateProduct: (id: string, input: ProductPatch): Promise<ProductView> =>
    api.send('PATCH', `/products/${id}`, productViewSchema, input),
  importProducts: (file: File, commit: boolean): Promise<ProductImportResult> =>
    api.upload('/products/import', productImportResultSchema, file, commit ? { commit: 'true' } : undefined),
  exportProducts: (): Promise<void> => api.download('/products/export', 'products.xlsx'),
  downloadTemplate: (): Promise<void> =>
    api.download('/products/export', 'products-template.xlsx', { template: 'true' }),
};
