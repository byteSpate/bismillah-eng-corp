/**
 * Return as exchange (prd.md A5: FR-A5-01…03, 05; schema.md §5 exchanges; trd.md §6.4; app-flow.md §4.5).
 * Always against an earlier sale. Returned lines are valued at what they were paid (net of
 * discounts, with their VAT share); replacements at the tier price plus the sale's VAT rate
 * (owner's choices 2026-12-13). Saved once; Admin voids with a reason.
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import {
  CASH_PAYMENT_METHODS,
  DAMAGE_TYPES,
  DOC_STATUSES,
  EXCHANGE_SETTLEMENTS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PRICE_TIERS,
  REFUND_STATUSES,
  RETURN_CONDITIONS,
} from '../enums';
import { moneySchema, qtySchema } from '../units';
import { listQuerySchema, objectIdSchema, phoneSchema } from './common';

const positiveQty = qtySchema.refine((v) => v > 0, 'Enter a quantity above 0');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

// ---------- finding the sale ----------
export const returnableQuerySchema = z.object({ q: z.string().trim().min(3, 'Type at least 3 characters').max(50) });
export type ReturnableQuery = z.infer<typeof returnableQuerySchema>;

const productRef = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  unit: z.object({ shortName: z.string(), allowDecimals: z.boolean() }),
});
const customerRef = z.object({ id: z.string(), code: z.string(), name: z.string(), phone: z.string().nullable() });

/** A sale as the exchange screen sees it: what can come back and what it is worth. No costs. */
export const returnableSaleSchema = z.object({
  id: z.string(),
  saleNo: z.string(),
  date: z.string(),
  customer: customerRef.nullable(),
  walkIn: z.object({ name: z.string().nullable(), phone: z.string().nullable() }),
  priceTier: z.enum(PRICE_TIERS),
  vatRate: z.string(),
  total: z.string(),
  lines: z.array(
    z.object({
      saleItemId: z.string(),
      product: productRef,
      qty: z.string(),
      unitPrice: z.string(),
      returnedQty: z.string(),
      returnable: z.string(),
      /** What the whole line was paid at (saleLineNets): returnValue() works the part value from it. */
      net: z.string(),
    }),
  ),
});
export type ReturnableSale = z.infer<typeof returnableSaleSchema>;

// ---------- create ----------
export const returnLineInputSchema = z
  .object({
    saleItemId: objectIdSchema,
    qty: positiveQty,
    condition: z.enum(RETURN_CONDITIONS),
    /** Required when FAULTY: the damage record's type. */
    damageType: z.enum(DAMAGE_TYPES).nullish(),
  })
  .refine((l) => l.condition !== 'FAULTY' || Boolean(l.damageType), { error: 'Pick what is wrong with it', path: ['damageType'] });

export const issueLineInputSchema = z.object({
  productId: objectIdSchema,
  qty: positiveQty,
  /** Per unit before VAT; the tier price unless overridden. */
  unitPrice: moneySchema,
});

export const exchangePaymentInputSchema = z.object({
  method: z.enum(CASH_PAYMENT_METHODS),
  amount: moneySchema.refine((v) => v > 0, 'Enter an amount above 0'),
  reference: optionalText(100),
});

export const createExchangeSchema = z
  .object({
    saleId: objectIdSchema,
    date: bizDateSchema,
    returnLines: z
      .array(returnLineInputSchema)
      .min(1, 'Pick at least one item coming back')
      .max(200)
      .refine((l) => new Set(l.map((x) => x.saleItemId)).size === l.length, 'A sale line is in the list twice'),
    issueLines: z
      .array(issueLineInputSchema)
      .max(200)
      .default([])
      .refine((l) => new Set(l.map((x) => x.productId)).size === l.length, 'A product is in the list twice'),
    /**
     * Must match the difference: EVEN at 0, CUSTOMER_PAYS above 0, CUSTOMER_CREDIT or
     * REFUND_REQUESTED below 0. A mismatch means prices changed under the form: 422.
     */
    settlement: z.enum(EXCHANGE_SETTLEMENTS),
    /** CUSTOMER_PAYS only: paid now, one row per method. The rest is due (named customers only). */
    payments: z.array(exchangePaymentInputSchema).max(10).default([]),
    /**
     * A walk-in's sale ending in credit or a refund request: who the money is owed to (owner's
     * choice 2026-12-13). A phone that already belongs to a customer uses that customer.
     */
    newCustomer: z.object({ name: z.string().trim().min(2, 'Enter a name').max(100), phone: phoneSchema }).nullish(),
    reason: optionalText(300),
    /** Manager/Admin go on past a customer's credit limit after a warning, as at the POS. */
    confirmOverLimit: z.boolean().default(false),
  })
  .superRefine((x, ctx) => {
    if (x.settlement !== 'CUSTOMER_PAYS' && x.payments.length) {
      ctx.addIssue({ code: 'custom', path: ['payments'], message: 'Only take payment when the customer owes the difference' });
    }
  });
export type CreateExchangeInput = z.infer<typeof createExchangeSchema>;
export type CreateExchangeFormInput = z.input<typeof createExchangeSchema>;

export const exchangeVoidInputSchema = z.object({ reason: z.string().trim().min(3, 'Say why, in a few words').max(300) });
export type ExchangeVoidInput = z.infer<typeof exchangeVoidInputSchema>;

// ---------- reading ----------
export const exchangeListQuerySchema = listQuerySchema
  .extend({
    saleId: objectIdSchema.optional(),
    customerId: objectIdSchema.optional(),
    settlement: z.enum(EXCHANGE_SETTLEMENTS).optional(),
    status: z.enum(DOC_STATUSES).optional(),
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { error: 'The start date is after the end date', path: ['to'] });
export type ExchangeListQuery = z.infer<typeof exchangeListQuerySchema>;

export const exchangeListItemSchema = z.object({
  id: z.string(),
  exchangeNo: z.string(),
  date: z.string(),
  sale: z.object({ id: z.string(), saleNo: z.string() }),
  customer: customerRef.nullable(),
  returnTotal: z.string(),
  issueTotal: z.string(),
  /** issueTotal − returnTotal: above 0 the customer pays, below 0 it is owed to them. */
  difference: z.string(),
  settlement: z.enum(EXCHANGE_SETTLEMENTS),
  paidAmount: z.string(),
  /** Of a positive difference, what is still owed. */
  due: z.string(),
  status: z.enum(DOC_STATUSES),
  createdBy: z.string().nullable(),
});
export type ExchangeListItem = z.infer<typeof exchangeListItemSchema>;

export const exchangeViewSchema = exchangeListItemSchema.extend({
  walkIn: z.object({ name: z.string().nullable(), phone: z.string().nullable() }),
  returnLines: z.array(
    z.object({
      saleItemId: z.string(),
      product: productRef,
      qty: z.string(),
      condition: z.enum(RETURN_CONDITIONS),
      /** What the returned qty was worth (its paid share). */
      amount: z.string(),
      damage: z.object({ id: z.string(), damageNo: z.string() }).nullable(),
    }),
  ),
  issueLines: z.array(z.object({ product: productRef, qty: z.string(), unitPrice: z.string(), amount: z.string() })),
  issueSubtotal: z.string(),
  vatRate: z.string(),
  issueVat: z.string(),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  payments: z.array(
    z.object({
      id: z.string(),
      paymentNo: z.string(),
      date: z.string(),
      method: z.enum(PAYMENT_METHODS),
      amount: z.string(),
      reference: z.string().nullable(),
      status: z.enum(DOC_STATUSES),
    }),
  ),
  refund: z.object({ id: z.string(), refundNo: z.string(), status: z.enum(REFUND_STATUSES) }).nullable(),
  reason: z.string().nullable(),
  void: z.object({ reason: z.string(), by: z.string(), at: z.string() }).nullable(),
  createdAt: z.string(),
});
export type ExchangeView = z.infer<typeof exchangeViewSchema>;
