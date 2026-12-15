/**
 * Stock adjustment after a physical count (prd.md FR-A7-03, schema.md §2 stockAdjustments,
 * trd.md §6.4 `/stock-adjustments`, app-flow.md §4.8). Admin only, a reason is required.
 * Saved once and never edited.
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { DOC_STATUSES } from '../enums';
import { qtySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

export const MAX_ADJUSTMENT_LINES = 1000;

export const createStockAdjustmentSchema = z.object({
  date: bizDateSchema,
  reason: z.string().trim().min(3, 'Say why, in a few words').max(300),
  lines: z
    .array(z.object({ productId: objectIdSchema, countedQty: qtySchema }))
    .min(1, 'Add at least one product')
    .max(MAX_ADJUSTMENT_LINES, `At most ${String(MAX_ADJUSTMENT_LINES)} products in one count`)
    .refine(
      (lines) => new Set(lines.map((l) => l.productId)).size === lines.length,
      'A product is in the list twice',
    ),
});
export type CreateStockAdjustmentInput = z.infer<typeof createStockAdjustmentSchema>;
export type CreateStockAdjustmentFormInput = z.input<typeof createStockAdjustmentSchema>;

export const stockAdjustmentListQuerySchema = listQuerySchema
  .extend({ from: bizDateSchema.optional(), to: bizDateSchema.optional() })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    error: 'The start date is after the end date',
    path: ['to'],
  });
export type StockAdjustmentListQuery = z.infer<typeof stockAdjustmentListQuerySchema>;

export const stockAdjustmentListItemSchema = z.object({
  id: z.string(),
  adjNo: z.string(),
  date: z.string(),
  reason: z.string(),
  /** Products counted. */
  lineCount: z.number().int(),
  /** Products whose stock changed (count ≠ system). */
  changedCount: z.number().int(),
  status: z.enum(DOC_STATUSES),
  createdBy: z.string().nullable(),
});
export type StockAdjustmentListItem = z.infer<typeof stockAdjustmentListItemSchema>;

export const stockAdjustmentViewSchema = stockAdjustmentListItemSchema.extend({
  lines: z.array(
    z.object({
      product: z.object({
        id: z.string(),
        code: z.string(),
        name: z.string(),
        unit: z.object({ shortName: z.string(), allowDecimals: z.boolean() }),
      }),
      /** Stock when the count was saved. */
      systemQty: z.string(),
      countedQty: z.string(),
      /** Signed: "+2.000", "-1.500", "0.000". */
      diffQty: z.string(),
    }),
  ),
  createdAt: z.string(),
});
export type StockAdjustmentView = z.infer<typeof stockAdjustmentViewSchema>;
