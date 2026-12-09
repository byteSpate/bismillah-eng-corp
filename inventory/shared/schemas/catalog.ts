/**
 * Catalog: categories, units and products (prd.md A1, schema.md §2, trd.md §6.4).
 * Money and quantities travel as decimal strings; the server stores paisa and milli-units.
 */
import { z } from 'zod';
import { PRICE_TIERS } from '../enums';
import { moneySchema, qtySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

const activeFilter = z.enum(['true', 'false']).optional();

// ---------- categories ----------
export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(60),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;
export const updateCategorySchema = z
  .object({ name: categoryInputSchema.shape.name.optional(), isActive: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export const categoryViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  isActive: z.boolean(),
  productCount: z.number().int(),
});
export type CategoryView = z.infer<typeof categoryViewSchema>;

// ---------- units ----------
export const unitInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(40),
  shortName: z.string().trim().min(1, 'Enter a short name').max(10),
  allowDecimals: z.boolean(),
});
export type UnitInput = z.infer<typeof unitInputSchema>;
export const updateUnitSchema = z
  .object({
    name: unitInputSchema.shape.name.optional(),
    shortName: unitInputSchema.shape.shortName.optional(),
    allowDecimals: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateUnitInput = z.infer<typeof updateUnitSchema>;
export const unitViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  shortName: z.string(),
  allowDecimals: z.boolean(),
  isActive: z.boolean(),
  productCount: z.number().int(),
});
export type UnitView = z.infer<typeof unitViewSchema>;

/** Categories and units: `?q&active`, all rows (they are short lists). */
export const masterListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  active: activeFilter,
});
export type MasterListQuery = z.infer<typeof masterListQuerySchema>;

// ---------- products ----------
/** Codes are stored upper-case, so "cb-1.5" and "CB-1.5" are the same product. */
export const productCodeSchema = z
  .string()
  .trim()
  .min(1, 'Enter a code')
  .max(40)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, 'Use letters, digits and . _ / - only')
  .transform((v) => v.toUpperCase());

export const productInputSchema = z.object({
  code: productCodeSchema,
  name: z.string().trim().min(1, 'Enter a name').max(120),
  categoryId: objectIdSchema,
  unitId: objectIdSchema,
  buyPrice: moneySchema,
  shopPrice: moneySchema,
  wholesalePrice: moneySchema,
  minStock: qtySchema,
});
export type ProductInput = z.infer<typeof productInputSchema>;
export type ProductFormInput = z.input<typeof productInputSchema>;

export const updateProductSchema = productInputSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const productListQuerySchema = listQuerySchema.extend({
  categoryId: objectIdSchema.optional(),
  lowStock: z.enum(['true']).optional(),
  active: activeFilter,
});
export type ProductListQuery = z.infer<typeof productListQuerySchema>;

export const productViewSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  category: z.object({ id: z.string(), name: z.string() }),
  unit: z.object({ id: z.string(), shortName: z.string(), allowDecimals: z.boolean() }),
  /** Cost fields: null for Showroom staff (app-flow.md §2). */
  buyPrice: z.string().nullable(),
  avgCost: z.string().nullable(),
  shopPrice: z.string(),
  wholesalePrice: z.string(),
  minStock: z.string(),
  stockQty: z.string(),
  damagedQty: z.string(),
  lowStock: z.boolean(),
  isActive: z.boolean(),
  createdAt: z.string(),
});
export type ProductView = z.infer<typeof productViewSchema>;

export const LOOKUP_LIMIT = 20;
export const productLookupQuerySchema = z.object({
  q: z.string().trim().min(1, 'Type a code or name').max(100),
  tier: z.enum(PRICE_TIERS).default('SHOP'),
});
export type ProductLookupQuery = z.infer<typeof productLookupQuerySchema>;
export const productLookupRowSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  unit: z.object({ shortName: z.string(), allowDecimals: z.boolean() }),
  price: z.string(),
  stockQty: z.string(),
});
export type ProductLookupRow = z.infer<typeof productLookupRowSchema>;

// ---------- Excel import ----------
/** Column headers of the import template and the export (same file round-trips). */
export const PRODUCT_COLUMNS = {
  code: 'Code',
  name: 'Name',
  category: 'Category',
  unit: 'Unit',
  buyPrice: 'Buy price',
  shopPrice: 'Shop price',
  wholesalePrice: 'Wholesale price',
  minStock: 'Min stock',
} as const;
export const MAX_IMPORT_ROWS = 10_000;

export const productImportQuerySchema = z.object({ commit: z.enum(['true']).optional() });
export const importErrorSchema = z.object({
  row: z.number().int(),
  column: z.string().nullable(),
  message: z.string(),
});
export type ImportError = z.infer<typeof importErrorSchema>;
export const productImportResultSchema = z.object({
  committed: z.boolean(),
  total: z.number().int(),
  toCreate: z.number().int(),
  toUpdate: z.number().int(),
  errors: z.array(importErrorSchema),
});
export type ProductImportResult = z.infer<typeof productImportResultSchema>;
