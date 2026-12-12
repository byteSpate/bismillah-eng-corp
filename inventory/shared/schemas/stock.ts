/** Stock history (prd.md FR-A7-02, schema.md §2 stockMovements, trd.md §6.4 `/products/:id/movements`). */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { STOCK_BUCKETS, STOCK_MOVEMENT_TYPES } from '../enums';
import { listQuerySchema } from './common';

/** What a movement came from: e.g. { type: 'SALE', id, no: 'SAL-2026-000318' }. */
export const docRefSchema = z.object({ type: z.string(), id: z.string(), no: z.string() });
export type DocRefView = z.infer<typeof docRefSchema>;

export const movementListQuerySchema = listQuerySchema
  .extend({
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
    type: z.enum(STOCK_MOVEMENT_TYPES).optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    error: 'The start date is after the end date',
    path: ['to'],
  });
export type MovementListQuery = z.infer<typeof movementListQuerySchema>;

export const movementViewSchema = z.object({
  id: z.string(),
  date: z.string(),
  type: z.enum(STOCK_MOVEMENT_TYPES),
  bucket: z.enum(STOCK_BUCKETS),
  /** Signed decimal string: "+5.000" in, "-2.000" out. */
  qty: z.string(),
  unitCost: z.string(),
  balanceAfter: z.string(),
  ref: docRefSchema,
  note: z.string().nullable(),
  /** Who made the movement (app-flow.md §4.8: history shows who adjusted and why). */
  by: z.string().nullable(),
  createdAt: z.string(),
});
export type MovementView = z.infer<typeof movementViewSchema>;
