import { z } from 'zod';

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
export const idParamsSchema = z.object({ id: objectIdSchema });

export const MAX_PAGE_SIZE = 100;
export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(25),
  q: z.string().trim().max(100).optional(),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

/** Bangladesh mobile number, 11 digits starting 01. */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^01\d{9}$/, 'Enter an 11-digit mobile number starting with 01');
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email'));

/** Excel imports (products, customers, suppliers): a dry run unless `?commit=true`. */
export const MAX_IMPORT_ROWS = 10_000;
export const importQuerySchema = z.object({ commit: z.enum(['true']).optional() });
export const importErrorSchema = z.object({ row: z.number().int(), column: z.string().nullable(), message: z.string() });
export type ImportError = z.infer<typeof importErrorSchema>;
export const importResultSchema = z.object({
  committed: z.boolean(),
  total: z.number().int(),
  toCreate: z.number().int(),
  toUpdate: z.number().int(),
  errors: z.array(importErrorSchema),
});
export type ImportResult = z.infer<typeof importResultSchema>;
export const exportQuerySchema = z.object({ template: z.enum(['true']).optional() });
