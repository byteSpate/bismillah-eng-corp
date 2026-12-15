/**
 * Supplier returns (prd.md FR-A6-02/03, schema.md §7 supplierReturns, trd.md §6.4 `/supplier-returns`,
 * app-flow.md §4.7). Held damage goes back to a supplier, who either replaces it (stock comes back
 * in when it arrives) or gives credit at our cost (owner's choice 2026-12-15), which lowers what we
 * owe at once. A replace qty that never comes can be switched to credit. Admin can void a return
 * before any replacement arrives.
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { DAMAGE_TYPES, DOC_STATUSES, SUPPLIER_RETURN_RESOLUTIONS, SUPPLIER_RETURN_STATES } from '../enums';
import { qtySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

const positiveQty = qtySchema.refine((v) => v > 0, 'Enter a quantity above 0');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const onceEach = (lines: readonly { damageId: string }[]) =>
  new Set(lines.map((l) => l.damageId)).size === lines.length;

// ---------- create ----------
export const supplierReturnLineInputSchema = z.object({
  damageId: objectIdSchema,
  qty: positiveQty,
  resolution: z.enum(SUPPLIER_RETURN_RESOLUTIONS),
});

export const createSupplierReturnSchema = z.object({
  supplierId: objectIdSchema,
  date: bizDateSchema,
  lines: z
    .array(supplierReturnLineInputSchema)
    .min(1, 'Pick at least one damage record')
    .max(200)
    .refine(onceEach, 'A damage record is in the list twice'),
  note: optionalText(300),
});
export type CreateSupplierReturnInput = z.infer<typeof createSupplierReturnSchema>;
export type CreateSupplierReturnFormInput = z.input<typeof createSupplierReturnSchema>;

/**
 * Settling open replace qty, per line (`POST /supplier-returns/:id/replacements` and `/credit`):
 * replacements take the goods into saleable stock; credit turns the qty into credit at our cost
 * (the supplier won't replace). Lines of 0 are skipped.
 */
export const settleSupplierReturnSchema = z.object({
  date: bizDateSchema,
  lines: z
    .array(z.object({ damageId: objectIdSchema, qty: qtySchema }))
    .min(1)
    .max(200)
    .refine(onceEach, 'A damage record is in the list twice')
    .refine((l) => l.some((x) => x.qty > 0), 'Enter a quantity on at least one line'),
  note: optionalText(300),
});
export type SettleSupplierReturnInput = z.infer<typeof settleSupplierReturnSchema>;
export type SettleSupplierReturnFormInput = z.input<typeof settleSupplierReturnSchema>;

export const supplierReturnVoidSchema = z.object({
  reason: z.string().trim().min(3, 'Say why, in a few words').max(300),
});
export type SupplierReturnVoidInput = z.infer<typeof supplierReturnVoidSchema>;

// ---------- reading ----------
export const supplierReturnListQuerySchema = listQuerySchema
  .extend({
    supplierId: objectIdSchema.optional(),
    state: z.enum(SUPPLIER_RETURN_STATES).optional(),
    status: z.enum(DOC_STATUSES).optional(),
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    error: 'The start date is after the end date',
    path: ['to'],
  });
export type SupplierReturnListQuery = z.infer<typeof supplierReturnListQuerySchema>;

export const supplierReturnListItemSchema = z.object({
  id: z.string(),
  returnNo: z.string(),
  date: z.string(),
  supplier: z.object({ id: z.string(), code: z.string(), name: z.string() }),
  /** Σ line qty × unit cost, paisa string. */
  value: z.string(),
  /** Credit given so far: credit lines plus replace qty switched to credit. */
  creditAmount: z.string(),
  /** Lines still waiting for replacements. */
  openLines: z.number().int(),
  state: z.enum(SUPPLIER_RETURN_STATES),
  status: z.enum(DOC_STATUSES),
  createdBy: z.string().nullable(),
});
export type SupplierReturnListItem = z.infer<typeof supplierReturnListItemSchema>;

export const supplierReturnLineViewSchema = z.object({
  damage: z.object({ id: z.string(), damageNo: z.string(), type: z.enum(DAMAGE_TYPES) }),
  product: z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    unit: z.object({ shortName: z.string(), allowDecimals: z.boolean() }),
  }),
  qty: z.string(),
  /** Per unit, paisa string: the damage record's cost. */
  unitCost: z.string(),
  /** qty × unit cost, rounded to paisa. */
  value: z.string(),
  resolution: z.enum(SUPPLIER_RETURN_RESOLUTIONS),
  replacedQty: z.string(),
  /** Replace qty switched to credit. */
  creditedQty: z.string(),
  /** Replace qty neither received nor credited yet. */
  openQty: z.string(),
  creditAmount: z.string(),
});
export type SupplierReturnLineView = z.infer<typeof supplierReturnLineViewSchema>;

export const supplierReturnViewSchema = supplierReturnListItemSchema.extend({
  lines: z.array(supplierReturnLineViewSchema),
  /** Each receipt of replacements or switch to credit, oldest first. */
  settlements: z.array(
    z.object({
      kind: z.enum(['REPLACEMENT', 'CREDIT']),
      date: z.string(),
      lines: z.array(
        z.object({ damageNo: z.string(), productCode: z.string(), qty: z.string(), amount: z.string() }),
      ),
      note: z.string().nullable(),
      by: z.string().nullable(),
      at: z.string(),
    }),
  ),
  note: z.string().nullable(),
  void: z.object({ reason: z.string(), by: z.string(), at: z.string() }).nullable(),
  createdAt: z.string(),
});
export type SupplierReturnView = z.infer<typeof supplierReturnViewSchema>;
