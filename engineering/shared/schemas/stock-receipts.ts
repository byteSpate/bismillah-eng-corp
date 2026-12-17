/**
 * Stock receipts: goods into Engineering stock (schema.md §2 stockReceipts, trd.md §6.4
 * `/stock-receipts`). Saving writes RECEIPT_IN movements; money owed goes through bills, not here.
 * A void takes the goods back out and is blocked once they have gone out (INSUFFICIENT_STOCK).
 * A receipt can name its supplier and the PO issued it fills (its `receivedQty`).
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { DOC_STATUSES } from '../enums';
import { costSchema, qtySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

export const MAX_RECEIPT_LINES = 200;

const optionalNote = z
  .string()
  .trim()
  .max(300)
  .nullish()
  .transform((v) => (v ? v : null));

export const receiptLineInputSchema = z.object({
  productId: objectIdSchema,
  qty: qtySchema.refine((v) => v > 0, 'Enter a quantity above 0'),
  unitCost: costSchema,
});

export const createStockReceiptSchema = z.object({
  date: bizDateSchema,
  /** Who the goods came from (optional; taken from the PO issued when there is one). */
  supplierId: objectIdSchema.nullish(),
  /** A PO issued: each product must be a goods line of it with that much left to receive. */
  vendorOrderId: objectIdSchema.nullish(),
  note: optionalNote,
  lines: z
    .array(receiptLineInputSchema)
    .min(1, 'Add at least one product')
    .max(MAX_RECEIPT_LINES, `At most ${String(MAX_RECEIPT_LINES)} products in one receipt`)
    .refine((lines) => new Set(lines.map((l) => l.productId)).size === lines.length, 'A product is in the list twice'),
});
export type CreateStockReceiptInput = z.infer<typeof createStockReceiptSchema>;
export type CreateStockReceiptFormInput = z.input<typeof createStockReceiptSchema>;

export const stockReceiptVoidSchema = z.object({ reason: z.string().trim().min(3, 'Say why, in a few words').max(300) });
export type StockReceiptVoidInput = z.infer<typeof stockReceiptVoidSchema>;

export const stockReceiptListQuerySchema = listQuerySchema
  .extend({
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
    status: z.enum(DOC_STATUSES).optional(),
    supplierId: objectIdSchema.optional(),
    vendorOrderId: objectIdSchema.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { error: 'The start date is after the end date', path: ['to'] });
export type StockReceiptListQuery = z.infer<typeof stockReceiptListQuerySchema>;

export const stockReceiptListItemSchema = z.object({
  id: z.string(),
  receiptNo: z.string(),
  date: z.string(),
  lineCount: z.number().int(),
  /** Σ qty × unit cost, money. */
  value: z.string(),
  status: z.enum(DOC_STATUSES),
  createdBy: z.string().nullable(),
});
export type StockReceiptListItem = z.infer<typeof stockReceiptListItemSchema>;

export const stockReceiptViewSchema = stockReceiptListItemSchema.extend({
  note: z.string().nullable(),
  supplier: z.object({ id: z.string(), code: z.string(), name: z.string() }).nullable(),
  vendorOrder: z.object({ id: z.string(), poNo: z.string() }).nullable(),
  lines: z.array(
    z.object({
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
    }),
  ),
  void: z.object({ reason: z.string(), by: z.string(), at: z.string() }).nullable(),
  createdAt: z.string(),
});
export type StockReceiptView = z.infer<typeof stockReceiptViewSchema>;
