/**
 * Damage (prd.md FR-A6-01/03, schema.md §7 damages, trd.md §6.4 `/damages`, app-flow.md §4.7).
 * Reporting moves stock from saleable to the damaged bucket. Admin then writes off (a loss in P&L)
 * or restores (found OK) all that is still held (owner's choice 2026-12-13); supplier returns (M2,
 * later) take held damage back to the supplier.
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { DAMAGE_SOURCES, DAMAGE_STATES, DAMAGE_TYPES } from '../enums';
import { qtySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

const reasonSchema = z.string().trim().min(3, 'Say why, in a few words').max(300);

export const createDamageSchema = z.object({
  date: bizDateSchema,
  productId: objectIdSchema,
  qty: qtySchema.refine((q) => q > 0, 'Enter a quantity above 0'),
  type: z.enum(DAMAGE_TYPES),
  reason: reasonSchema,
});
export type CreateDamageInput = z.infer<typeof createDamageSchema>;
export type CreateDamageFormInput = z.input<typeof createDamageSchema>;

/** Write-off needs a reason (app-flow.md §8); restore takes an optional note. */
export const writeOffDamageSchema = z.object({ reason: reasonSchema });
export type WriteOffDamageInput = z.infer<typeof writeOffDamageSchema>;
export const restoreDamageSchema = z.object({
  note: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((v) => (v ? v : null)),
});
export type RestoreDamageInput = z.infer<typeof restoreDamageSchema>;

const filters = {
  productId: objectIdSchema.optional(),
  type: z.enum(DAMAGE_TYPES).optional(),
  state: z.enum(DAMAGE_STATES).optional(),
  from: bizDateSchema.optional(),
  to: bizDateSchema.optional(),
};
const datesInOrder = (q: { from?: string | undefined; to?: string | undefined }) => !q.from || !q.to || q.from <= q.to;
const datesError = { error: 'The start date is after the end date', path: ['to'] };

export const damageListQuerySchema = listQuerySchema.extend(filters).refine(datesInOrder, datesError);
export type DamageListQuery = z.infer<typeof damageListQuerySchema>;

/** The printed report (FR-A6-03): the same filters, every row. */
export const damageReportQuerySchema = z.object({ q: z.string().trim().max(100).default(''), ...filters }).refine(datesInOrder, datesError);
export type DamageReportQuery = z.infer<typeof damageReportQuerySchema>;

export const damageListItemSchema = z.object({
  id: z.string(),
  damageNo: z.string(),
  date: z.string(),
  product: z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    unit: z.object({ shortName: z.string(), allowDecimals: z.boolean() }),
  }),
  type: z.enum(DAMAGE_TYPES),
  qty: z.string(),
  /** qty − returned to the supplier, while HELD; else "0.000". */
  heldQty: z.string(),
  /** Per unit, paisa string ("12.50"), at the average cost when reported. */
  unitCost: z.string(),
  /** qty × unitCost, rounded to paisa. */
  value: z.string(),
  reason: z.string(),
  source: z.enum(DAMAGE_SOURCES),
  state: z.enum(DAMAGE_STATES),
  createdBy: z.string().nullable(),
});
export type DamageListItem = z.infer<typeof damageListItemSchema>;

export const damageViewSchema = damageListItemSchema.extend({
  returnedQty: z.string(),
  /** Who wrote it off or restored it. */
  decision: z.object({ by: z.string(), at: z.string(), note: z.string().nullable() }).nullable(),
  createdAt: z.string(),
});
export type DamageView = z.infer<typeof damageViewSchema>;
