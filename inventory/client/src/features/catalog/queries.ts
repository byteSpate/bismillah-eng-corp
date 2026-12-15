import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PriceTier } from '@shared/enums';
import type { CategoryInput, UnitInput, UpdateCategoryInput, UpdateUnitInput } from '@shared/schemas/catalog';
import { catalogApi, type MovementParams, type ProductBody, type ProductListParams, type ProductPatch } from './api';

export const catalogKeys = {
  categories: ['categories'] as const,
  units: ['units'] as const,
  products: ['products'] as const,
  productList: (p: ProductListParams) => ['products', 'list', p] as const,
  product: (id: string) => ['products', 'one', id] as const,
  movements: (id: string, p: MovementParams) => ['products', 'movements', id, p] as const,
  lookup: (q: string, tier: PriceTier) => ['products', 'lookup', q, tier] as const,
};

/** Category and unit lists are short and change rarely: cache them for the session. */
const MASTER_STALE_MS = 5 * 60_000;

export function useCategories() {
  return useQuery({
    queryKey: catalogKeys.categories,
    queryFn: catalogApi.categories,
    staleTime: MASTER_STALE_MS,
  });
}
export function useUnits() {
  return useQuery({ queryKey: catalogKeys.units, queryFn: catalogApi.units, staleTime: MASTER_STALE_MS });
}
export function useProducts(params: ProductListParams) {
  return useQuery({
    queryKey: catalogKeys.productList(params),
    queryFn: () => catalogApi.products(params),
    placeholderData: keepPreviousData,
  });
}

/** Any catalog write can change counts or names shown elsewhere, so refresh all three lists. */
function useInvalidateCatalog() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: catalogKeys.categories }),
      queryClient.invalidateQueries({ queryKey: catalogKeys.units }),
      queryClient.invalidateQueries({ queryKey: catalogKeys.products }),
    ]);
}

/** Create (no id) or update (id) in one mutation, so a dialog serves both. */
export type Save<C, U> = { id: null; input: C } | { id: string; input: U };

export function useSaveCategory() {
  const onSuccess = useInvalidateCatalog();
  return useMutation({
    mutationFn: (save: Save<CategoryInput, UpdateCategoryInput>) =>
      save.id === null
        ? catalogApi.createCategory(save.input)
        : catalogApi.updateCategory(save.id, save.input),
    onSuccess,
  });
}
export function useDeleteCategory() {
  const onSuccess = useInvalidateCatalog();
  return useMutation({ mutationFn: catalogApi.deleteCategory, onSuccess });
}

export function useSaveUnit() {
  const onSuccess = useInvalidateCatalog();
  return useMutation({
    mutationFn: (save: Save<UnitInput, UpdateUnitInput>) =>
      save.id === null ? catalogApi.createUnit(save.input) : catalogApi.updateUnit(save.id, save.input),
    onSuccess,
  });
}
export function useDeleteUnit() {
  const onSuccess = useInvalidateCatalog();
  return useMutation({ mutationFn: catalogApi.deleteUnit, onSuccess });
}

export function useSaveProduct() {
  const onSuccess = useInvalidateCatalog();
  return useMutation({
    mutationFn: (save: Save<ProductBody, ProductPatch>) =>
      save.id === null ? catalogApi.createProduct(save.input) : catalogApi.updateProduct(save.id, save.input),
    onSuccess,
  });
}

export function useImportProducts() {
  const onSuccess = useInvalidateCatalog();
  return useMutation({
    mutationFn: ({ file, commit }: { file: File; commit: boolean }) =>
      catalogApi.importProducts(file, commit),
    onSuccess: async (result) => {
      if (result.committed) await onSuccess();
    },
  });
}

export function useProduct(id: string) {
  return useQuery({ queryKey: catalogKeys.product(id), queryFn: () => catalogApi.product(id) });
}
export function useMovements(id: string, params: MovementParams) {
  return useQuery({
    queryKey: catalogKeys.movements(id, params),
    queryFn: () => catalogApi.movements(id, params),
    placeholderData: keepPreviousData,
  });
}

/** Product search by code or name (FR-A5-02 lookup). Empty text → no request. */
export function useProductLookup(q: string, tier: PriceTier = 'SHOP') {
  return useQuery({
    queryKey: catalogKeys.lookup(q, tier),
    queryFn: () => catalogApi.lookup(q, tier),
    enabled: q !== '',
    placeholderData: keepPreviousData,
  });
}
