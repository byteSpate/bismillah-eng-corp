/**
 * Sales at the counter (prd.md A4: FR-A4-01…07, schema.md §5 sales, trd.md §6.4 Sales, app-flow.md §4.3).
 * A sale is saved once and never edited: voided with a reason (Admin), which also voids its money receipts.
 */
import { z } from 'zod';
import { documentTotals, lineValue } from '../calc';
import { bizDateSchema } from '../dates';
import { CASH_PAYMENT_METHODS, DOC_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES, PRICE_TIERS } from '../enums';
import { moneySchema, qtySchema, rateSchema } from '../units';
import { listQuerySchema, objectIdSchema, phoneSchema } from './common';

const positiveQty = qtySchema.refine((v) => v > 0, 'Enter a quantity above 0');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

// ---------- create ----------
export const saleItemInputSchema = z.object({
  productId: objectIdSchema,
  qty: positiveQty,
  /** Money per unit charged; the tier price unless overridden. */
  unitPrice: moneySchema,
  discount: moneySchema.default(0),
});

export const salePaymentInputSchema = z.object({
  method: z.enum(CASH_PAYMENT_METHODS),
  amount: moneySchema.refine((v) => v > 0, 'Enter an amount above 0'),
  reference: optionalText(100),
});

export const walkInSchema = z.object({
  name: optionalText(100),
  phone: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v : null))
    .pipe(phoneSchema.nullable()),
});

export const createSaleSchema = z
  .object({
    date: bizDateSchema,
    /** null = walk-in. */
    customerId: objectIdSchema.nullable(),
    walkIn: walkInSchema.nullish().transform((v) => v ?? { name: null, phone: null }),
    items: z
      .array(saleItemInputSchema)
      .min(1, 'Add at least one item')
      .max(200)
      .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, 'A product is in the list twice'),
    discount: moneySchema.default(0),
    /** Percent; one of the allowed VAT rates in settings. */
    vatRate: rateSchema,
    extraCharges: moneySchema.default(0),
    /** Paid now, one row per method. Empty = all due (named customers only). */
    payments: z.array(salePaymentInputSchema).max(10).default([]),
    note: optionalText(500),
    /** Manager/Admin go on past a distributor's credit limit after a warning (app-flow.md §4.3). */
    confirmOverLimit: z.boolean().default(false),
  })
  .superRefine((s, ctx) => {
    const tooBig = s.items.flatMap((item, i) => (item.discount > lineValue(item.qty, item.unitPrice) ? [i] : []));
    for (const i of tooBig) {
      ctx.addIssue({ code: 'custom', path: ['items', i, 'discount'], message: 'The discount is more than the line value' });
    }
    if (tooBig.length) return;
    let total: number;
    try {
      total = documentTotals({ lines: s.items, discount: s.discount, vatRate: s.vatRate, extraCharges: s.extraCharges }).total;
    } catch {
      ctx.addIssue({ code: 'custom', path: ['discount'], message: 'The discount is more than the subtotal' });
      return;
    }
    const paid = s.payments.reduce((sum, p) => sum + p.amount, 0);
    if (paid > total) {
      ctx.addIssue({ code: 'custom', path: ['payments'], message: 'The payments are more than the total. Give the rest back as change.' });
    }
  });
export type CreateSaleInput = z.infer<typeof createSaleSchema>;
export type CreateSaleFormInput = z.input<typeof createSaleSchema>;

export const saleVoidInputSchema = z.object({ reason: z.string().trim().min(3, 'Say why, in a few words').max(300) });
export type SaleVoidInput = z.infer<typeof saleVoidInputSchema>;

// ---------- reading ----------
export const saleListQuerySchema = listQuerySchema
  .extend({
    customerId: objectIdSchema.optional(),
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
    paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
    status: z.enum(DOC_STATUSES).optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { error: 'The start date is after the end date', path: ['to'] });
export type SaleListQuery = z.infer<typeof saleListQuerySchema>;

const partyRef = z.object({ id: z.string(), code: z.string(), name: z.string(), phone: z.string().nullable() });

export const saleListItemSchema = z.object({
  id: z.string(),
  saleNo: z.string(),
  date: z.string(),
  /** null = walk-in. */
  customer: partyRef.nullable(),
  walkIn: z.object({ name: z.string().nullable(), phone: z.string().nullable() }),
  total: z.string(),
  paidAmount: z.string(),
  /** total − paid, never below 0. */
  due: z.string(),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  status: z.enum(DOC_STATUSES),
  createdBy: z.string().nullable(),
});
export type SaleListItem = z.infer<typeof saleListItemSchema>;

export const saleItemViewSchema = z.object({
  id: z.string(),
  product: z.object({
    id: z.string(),
    code: z.string(),
    name: z.string(),
    unit: z.object({ shortName: z.string(), allowDecimals: z.boolean() }),
  }),
  qty: z.string(),
  /** The tier price when the sale was made. */
  listPrice: z.string(),
  unitPrice: z.string(),
  priceOverridden: z.boolean(),
  discount: z.string(),
  lineTotal: z.string(),
  returnedQty: z.string(),
});
export type SaleItemView = z.infer<typeof saleItemViewSchema>;

export const saleViewSchema = saleListItemSchema.extend({
  priceTier: z.enum(PRICE_TIERS),
  items: z.array(saleItemViewSchema),
  subtotal: z.string(),
  discount: z.string(),
  vatRate: z.string(),
  vatAmount: z.string(),
  extraCharges: z.string(),
  /** Cost of the goods sold: null for Showroom staff. */
  costTotal: z.string().nullable(),
  note: z.string().nullable(),
  payments: z.array(
    z.object({
      id: z.string(),
      paymentNo: z.string(),
      date: z.string(),
      method: z.enum(PAYMENT_METHODS),
      /** The part of the receipt allocated to this sale. */
      amount: z.string(),
      reference: z.string().nullable(),
      status: z.enum(DOC_STATUSES),
    }),
  ),
  void: z.object({ reason: z.string(), by: z.string(), at: z.string() }).nullable(),
  createdAt: z.string(),
});
export type SaleView = z.infer<typeof saleViewSchema>;

/** GET /sales/today-summary: today's active sales and the money taken for them. */
export const todaySummarySchema = z.object({
  date: z.string(),
  count: z.number().int(),
  total: z.string(),
  cash: z.string(),
  bank: z.string(),
  mobile: z.string(),
  due: z.string(),
});
export type TodaySummary = z.infer<typeof todaySummarySchema>;

/** GET /sales/pos-config: what the counter needs that only Admin can otherwise read. */
export const posConfigSchema = z.object({
  vat: z.object({ defaultRate: z.string(), allowedRates: z.array(z.string()) }),
});
export type PosConfig = z.infer<typeof posConfigSchema>;
