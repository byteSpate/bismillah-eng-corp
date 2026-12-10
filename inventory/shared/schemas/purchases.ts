/**
 * Purchases (prd.md A3: FR-A3-02…04, schema.md §4, trd.md §6.4 Purchases, app-flow.md §4.2).
 * A purchase is saved once and never edited: received now or later in parts (goods receipts),
 * paid now in part or in full, voided with a reason.
 */
import { z } from 'zod';
import { lineValue, purchaseTotals } from '../calc';
import { bizDateSchema } from '../dates';
import {
  CASH_PAYMENT_METHODS,
  DOC_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  RECEIVE_STATUSES,
} from '../enums';
import { moneySchema, qtySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

const positiveQty = qtySchema.refine((v) => v > 0, 'Enter a quantity above 0');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/** A reason for voiding: shown in the audit log and on the document. */
export const voidReasonSchema = z.string().trim().min(3, 'Say why, in a few words').max(300);
export const voidInputSchema = z.object({ reason: voidReasonSchema });
export type VoidInput = z.infer<typeof voidInputSchema>;

// ---------- create ----------
export const purchaseItemInputSchema = z.object({
  productId: objectIdSchema,
  qty: positiveQty,
  /** Money per unit, as on the supplier's bill. */
  unitCost: moneySchema,
  /** Money off this line. */
  discount: moneySchema.default(0),
});

export const purchasePaymentInputSchema = z.object({
  amount: moneySchema,
  method: z.enum(CASH_PAYMENT_METHODS),
  reference: optionalText(100),
});

export const createPurchaseSchema = z
  .object({
    supplierId: objectIdSchema,
    date: bizDateSchema,
    supplierInvoiceNo: optionalText(60),
    items: z
      .array(purchaseItemInputSchema)
      .min(1, 'Add at least one item')
      .max(200)
      .refine(
        (items) => new Set(items.map((i) => i.productId)).size === items.length,
        'A product is in the list twice',
      ),
    discount: moneySchema.default(0),
    vatAmount: moneySchema.default(0),
    otherCharges: moneySchema.default(0),
    receiveNow: z.boolean(),
    /** Paid now; leave out (or 0) for a purchase on credit. */
    payment: purchasePaymentInputSchema.optional(),
    note: optionalText(500),
  })
  .superRefine((p, ctx) => {
    const tooBig = p.items.flatMap((item, i) =>
      item.discount > lineValue(item.qty, item.unitCost) ? [i] : [],
    );
    for (const i of tooBig) {
      ctx.addIssue({
        code: 'custom',
        path: ['items', i, 'discount'],
        message: 'The discount is more than the line value',
      });
    }
    if (tooBig.length) return;
    let total: number;
    try {
      total = purchaseTotals({
        lines: p.items,
        discount: p.discount,
        vatAmount: p.vatAmount,
        otherCharges: p.otherCharges,
      }).total;
    } catch {
      ctx.addIssue({ code: 'custom', path: ['discount'], message: 'The discount is more than the subtotal' });
      return;
    }
    if (p.payment && p.payment.amount > total) {
      ctx.addIssue({
        code: 'custom',
        path: ['payment', 'amount'],
        message: 'That is more than the total. Record the extra as a supplier advance from Payments.',
      });
    }
  });
export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;
export type CreatePurchaseFormInput = z.input<typeof createPurchaseSchema>;

// ---------- receive ----------
export const receiptInputSchema = z.object({
  date: bizDateSchema,
  lines: z
    .array(z.object({ itemId: objectIdSchema, qty: positiveQty }))
    .min(1, 'Enter at least one quantity received')
    .refine(
      (lines) => new Set(lines.map((l) => l.itemId)).size === lines.length,
      'An item is in the list twice',
    ),
});
export type ReceiptInput = z.infer<typeof receiptInputSchema>;
export type ReceiptFormInput = z.input<typeof receiptInputSchema>;

// ---------- reading ----------
export const purchaseListQuerySchema = listQuerySchema
  .extend({
    supplierId: objectIdSchema.optional(),
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
    paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
    receiveStatus: z.enum(RECEIVE_STATUSES).optional(),
    status: z.enum(DOC_STATUSES).optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    error: 'The start date is after the end date',
    path: ['to'],
  });
export type PurchaseListQuery = z.infer<typeof purchaseListQuerySchema>;

export const pendingListQuerySchema = listQuerySchema.extend({ supplierId: objectIdSchema.optional() });
export type PendingListQuery = z.infer<typeof pendingListQuerySchema>;

const partyRef = z.object({ id: z.string(), code: z.string(), name: z.string() });
const productRef = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  unit: z.object({ shortName: z.string(), allowDecimals: z.boolean() }),
});

export const purchaseListItemSchema = z.object({
  id: z.string(),
  purchaseNo: z.string(),
  date: z.string(),
  supplier: partyRef,
  supplierInvoiceNo: z.string().nullable(),
  total: z.string(),
  paidAmount: z.string(),
  /** total − paid, never below 0. */
  due: z.string(),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  receiveStatus: z.enum(RECEIVE_STATUSES),
  status: z.enum(DOC_STATUSES),
});
export type PurchaseListItem = z.infer<typeof purchaseListItemSchema>;

export const purchaseItemViewSchema = z.object({
  id: z.string(),
  product: productRef,
  orderedQty: z.string(),
  receivedQty: z.string(),
  unitCost: z.string(),
  discount: z.string(),
  lineTotal: z.string(),
  /** Cost per unit with the header discount and other charges spread in; VAT left out. */
  landedUnitCost: z.string(),
});
export type PurchaseItemView = z.infer<typeof purchaseItemViewSchema>;

export const purchaseViewSchema = purchaseListItemSchema.extend({
  items: z.array(purchaseItemViewSchema),
  subtotal: z.string(),
  discount: z.string(),
  vatAmount: z.string(),
  otherCharges: z.string(),
  note: z.string().nullable(),
  receipts: z.array(
    z.object({
      id: z.string(),
      receiptNo: z.string(),
      date: z.string(),
      lines: z.array(z.object({ itemId: z.string(), qty: z.string() })),
      status: z.enum(DOC_STATUSES),
    }),
  ),
  payments: z.array(
    z.object({
      id: z.string(),
      paymentNo: z.string(),
      date: z.string(),
      method: z.enum(PAYMENT_METHODS),
      /** The part of the payment allocated to this purchase. */
      amount: z.string(),
      status: z.enum(DOC_STATUSES),
    }),
  ),
  void: z.object({ reason: z.string(), by: z.string(), at: z.string() }).nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type PurchaseView = z.infer<typeof purchaseViewSchema>;

/** One row per item still waiting to come in (GET /purchases/pending). */
export const pendingItemSchema = z.object({
  purchaseId: z.string(),
  purchaseNo: z.string(),
  date: z.string(),
  supplier: partyRef,
  itemId: z.string(),
  product: productRef,
  orderedQty: z.string(),
  receivedQty: z.string(),
  remainingQty: z.string(),
});
export type PendingItem = z.infer<typeof pendingItemSchema>;
