/**
 * PO issued to a supplier or subcontractor (prd.md FR-B2-01, FR-B2-04; schema.md §9 vendorOrders;
 * trd.md §6.4 `/vendor-orders`; app-flow.md §5.2). Saved as a Draft (editable), then Issued (locked,
 * PDF to send), or Cancelled. Bills and stock receipts made from it fill `billedQty` / `receivedQty`.
 * No stock or money effect by itself. Admin only (`eng.manage`).
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { ORDER_LINE_TYPES, VENDOR_ORDER_STATES } from '../enums';
import { moneySchema, qtySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

export const MAX_VENDOR_ORDER_LINES = 200;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/**
 * GOODS with `productId`: an Engineering product, received into stock later (description and unit
 * default from it). GOODS without one: materials used on site, never in stock. SERVICE: free text.
 */
export const vendorOrderLineInputSchema = z
  .object({
    lineType: z.enum(ORDER_LINE_TYPES),
    productId: objectIdSchema.nullish(),
    description: optionalText(300),
    unitLabel: optionalText(20),
    qty: qtySchema.refine((v) => v > 0, 'Enter a quantity above 0'),
    rate: moneySchema,
  })
  .superRefine((l, ctx) => {
    if (l.lineType === 'SERVICE' && l.productId) ctx.addIssue({ code: 'custom', path: ['productId'], message: 'A service line has no product' });
    if (!l.productId) {
      if (!l.description) ctx.addIssue({ code: 'custom', path: ['description'], message: 'Describe the item' });
      if (!l.unitLabel) ctx.addIssue({ code: 'custom', path: ['unitLabel'], message: 'Enter a unit, e.g. pcs or job' });
    }
  });
export type VendorOrderLineInput = z.infer<typeof vendorOrderLineInputSchema>;

const fields = {
  supplierId: objectIdSchema,
  /** The customer job this is for, if any. */
  orderId: objectIdSchema.nullish(),
  date: bizDateSchema,
  expectedDate: bizDateSchema.nullish(),
  lines: z
    .array(vendorOrderLineInputSchema)
    .min(1, 'Add at least one line')
    .max(MAX_VENDOR_ORDER_LINES, `At most ${String(MAX_VENDOR_ORDER_LINES)} lines in one PO`),
  /** The supplier's VAT as an amount (their rate is theirs). */
  vatAmount: moneySchema.default(0),
  terms: optionalText(1000),
};
const datesInOrder = (v: { date?: string | undefined; expectedDate?: string | null | undefined }, ctx: z.RefinementCtx) => {
  if (v.date && v.expectedDate && v.expectedDate < v.date) ctx.addIssue({ code: 'custom', path: ['expectedDate'], message: 'The expected date is before the PO date' });
};

export const createVendorOrderSchema = z.object(fields).superRefine(datesInOrder);
export type CreateVendorOrderInput = z.infer<typeof createVendorOrderSchema>;
export type CreateVendorOrderFormInput = z.input<typeof createVendorOrderSchema>;

/** A Draft only; once issued it is locked. */
export const updateVendorOrderSchema = z
  .object(fields)
  .partial()
  .superRefine(datesInOrder)
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field');
export type UpdateVendorOrderInput = z.infer<typeof updateVendorOrderSchema>;

export const vendorOrderCancelSchema = z.object({ reason: z.string().trim().min(3, 'Say why, in a few words').max(300) });
export type VendorOrderCancelInput = z.infer<typeof vendorOrderCancelSchema>;

export const vendorOrderListQuerySchema = listQuerySchema
  .extend({
    supplierId: objectIdSchema.optional(),
    orderId: objectIdSchema.optional(),
    state: z.enum(VENDOR_ORDER_STATES).optional(),
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { error: 'The start date is after the end date', path: ['to'] });
export type VendorOrderListQuery = z.infer<typeof vendorOrderListQuerySchema>;

export const vendorOrderListItemSchema = z.object({
  id: z.string(),
  poNo: z.string(),
  date: z.string(),
  expectedDate: z.string().nullable(),
  supplier: z.object({ id: z.string(), code: z.string(), name: z.string() }),
  order: z.object({ id: z.string(), orderNo: z.string(), title: z.string() }).nullable(),
  total: z.string(),
  state: z.enum(VENDOR_ORDER_STATES),
  createdBy: z.string().nullable(),
});
export type VendorOrderListItem = z.infer<typeof vendorOrderListItemSchema>;

export const vendorOrderLineViewSchema = z.object({
  id: z.string(),
  lineType: z.enum(ORDER_LINE_TYPES),
  product: z.object({ id: z.string(), code: z.string(), name: z.string(), allowDecimals: z.boolean() }).nullable(),
  description: z.string(),
  unitLabel: z.string(),
  qty: z.string(),
  rate: z.string(),
  amount: z.string(),
  billedQty: z.string(),
  /** GOODS with a product only: received through stock receipts. */
  receivedQty: z.string(),
});
export type VendorOrderLineView = z.infer<typeof vendorOrderLineViewSchema>;

export const vendorOrderViewSchema = vendorOrderListItemSchema.extend({
  lines: z.array(vendorOrderLineViewSchema),
  subtotal: z.string(),
  vatAmount: z.string(),
  terms: z.string().nullable(),
  issuedAt: z.string().nullable(),
  cancel: z.object({ reason: z.string(), by: z.string(), at: z.string() }).nullable(),
  createdAt: z.string(),
});
export type VendorOrderView = z.infer<typeof vendorOrderViewSchema>;
