/**
 * Engineering opening balance (prd.md FR-B8-02, schema.md §2, trd.md §6.4 `/opening`, "as in Inventory").
 * Draft: Admin enters stock lines (qty + unit cost per product) and parties' opening dues.
 * Lock posts OPENING movements and ledger entries. After lock every change needs a reason.
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { OPENING_STATUSES } from '../enums';
import { costSchema, moneySchema, qtySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

export const openingViewSchema = z.object({
  status: z.enum(OPENING_STATUSES),
  asOfDate: z.string(),
  lockedAt: z.string().nullable(),
  lockedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  stockLines: z.number().int(),
  /** Σ qty × unit cost, money. */
  stockValue: z.string(),
  customersWithDue: z.number().int(),
  customerDues: z.string(),
  suppliersWithPayable: z.number().int(),
  supplierPayables: z.string(),
});
export type OpeningView = z.infer<typeof openingViewSchema>;

export const updateOpeningSchema = z.object({ asOfDate: bizDateSchema });
export type UpdateOpeningInput = z.infer<typeof updateOpeningSchema>;

export const openingLineListQuerySchema = listQuerySchema;
export type OpeningLineListQuery = z.infer<typeof openingLineListQuerySchema>;

export const openingLineViewSchema = z.object({
  id: z.string(),
  product: z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    unit: z.object({ shortName: z.string(), allowDecimals: z.boolean() }),
  }),
  qty: z.string(),
  unitCost: z.string(),
  /** qty × unit cost, money. */
  value: z.string(),
});
export type OpeningLineView = z.infer<typeof openingLineViewSchema>;

/** The editable part of a line: what the line dialog's form holds. */
export const openingLineFieldsSchema = z.object({ qty: qtySchema, unitCost: costSchema });
export type OpeningLineFieldsInput = z.input<typeof openingLineFieldsSchema>;

/** One line per product. Quantity "0" removes the line. */
export const openingLineInputSchema = openingLineFieldsSchema.extend({ productId: objectIdSchema });
export type OpeningLineFormInput = z.input<typeof openingLineInputSchema>;

/** PUT /opening/stock-lines (draft only): each line replaces that product's line. */
export const putOpeningLinesSchema = z.object({
  lines: z
    .array(openingLineInputSchema)
    .min(1, 'Send at least one line')
    .max(1000)
    .refine((lines) => new Set(lines.map((l) => l.productId)).size === lines.length, 'A product is in the list twice'),
});
export type PutOpeningLinesInput = z.infer<typeof putOpeningLinesSchema>;

export const OPENING_COLUMNS = { code: 'Code', qty: 'Quantity', unitCost: 'Unit cost' } as const;

// ---------- changes after lock ----------
export const openingReasonSchema = z.string().trim().min(3, 'Say why, in a few words').max(300);

/** The form parts of a change: a stock line's new values, or a party's new opening due. */
export const stockChangeFieldsSchema = openingLineFieldsSchema.extend({ reason: openingReasonSchema });
export type StockChangeFieldsInput = z.input<typeof stockChangeFieldsSchema>;
export const dueChangeFieldsSchema = z.object({ amount: moneySchema, reason: openingReasonSchema });
export type DueChangeFieldsInput = z.input<typeof dueChangeFieldsSchema>;

export const openingChangeSchema = z.discriminatedUnion('target', [
  stockChangeFieldsSchema.extend({ target: z.literal('STOCK'), productId: objectIdSchema }),
  dueChangeFieldsSchema.extend({ target: z.literal('CUSTOMER'), customerId: objectIdSchema }),
  dueChangeFieldsSchema.extend({ target: z.literal('SUPPLIER'), supplierId: objectIdSchema }),
]);
export type OpeningChangeInput = z.infer<typeof openingChangeSchema>;
export type OpeningChangeFormInput = z.input<typeof openingChangeSchema>;
