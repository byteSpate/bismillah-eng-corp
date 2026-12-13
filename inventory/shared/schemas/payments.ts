/**
 * Payments (schema.md §6, trd.md §6.4 `/payments`, app-flow.md §4.2a). M1 builds payments out to
 * suppliers: later payments against purchases and the opening payable, advances (money left
 * unallocated), and using an advance (method CREDIT_BALANCE). Payments in come with sales (M2).
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import {
  DOC_STATUSES,
  PARTY_TYPES,
  PAYMENT_DIRECTIONS,
  PAYMENT_DOC_TYPES,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  SUPPLIER_PAYMENT_DOC_TYPES,
  type PaymentMethod,
} from '../enums';
import { moneySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

/**
 * On supplier payments CREDIT_BALANCE means using money already paid ahead. Kept here, not in
 * enums, so it stays out of the client's entry bundle (NFR-8).
 */
export const SUPPLIER_METHOD_LABELS: Record<PaymentMethod, string> = {
  ...PAYMENT_METHOD_LABELS,
  CREDIT_BALANCE: 'Supplier advance',
};

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

// ---------- create ----------
/** One allocation. Rows left at 0 are dropped, so a form can send a row per open item. */
export const paymentAllocationInputSchema = z.object({
  docType: z.enum(SUPPLIER_PAYMENT_DOC_TYPES),
  /** The purchase; for OPENING, the supplier itself. */
  docId: objectIdSchema,
  amount: moneySchema,
});

export const createPaymentSchema = z
  .object({
    /** Only OUT in M1; IN (customers) arrives with sales in M2. */
    direction: z.literal('OUT'),
    supplierId: objectIdSchema,
    date: bizDateSchema,
    method: z.enum(PAYMENT_METHODS),
    amount: moneySchema.refine((v) => v > 0, 'Enter an amount above 0'),
    reference: optionalText(100),
    note: optionalText(300),
    allocations: z
      .array(paymentAllocationInputSchema)
      .max(500)
      .transform((list) => list.filter((a) => a.amount > 0)),
  })
  .superRefine((p, ctx) => {
    const keys = p.allocations.map((a) => `${a.docType}:${a.docId}`);
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({ code: 'custom', path: ['allocations'], message: 'A purchase is in the list twice' });
      return;
    }
    const allocated = p.allocations.reduce((s, a) => s + a.amount, 0);
    if (allocated > p.amount) {
      ctx.addIssue({
        code: 'custom',
        path: ['amount'],
        message: 'The amounts against purchases add up to more than the payment',
      });
    } else if (p.method === 'CREDIT_BALANCE' && allocated !== p.amount) {
      ctx.addIssue({
        code: 'custom',
        path: ['amount'],
        message: 'Put all of the advance used against purchases or the opening payable',
      });
    }
  });
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export type CreatePaymentFormInput = z.input<typeof createPaymentSchema>;

// ---------- reading ----------
export const paymentListQuerySchema = listQuerySchema
  .extend({
    supplierId: objectIdSchema.optional(),
    method: z.enum(PAYMENT_METHODS).optional(),
    status: z.enum(DOC_STATUSES).optional(),
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    error: 'The start date is after the end date',
    path: ['to'],
  });
export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;

const partyRef = z.object({ id: z.string(), code: z.string(), name: z.string() });

export const paymentListItemSchema = z.object({
  id: z.string(),
  paymentNo: z.string(),
  date: z.string(),
  direction: z.enum(PAYMENT_DIRECTIONS),
  partyType: z.enum(PARTY_TYPES),
  party: partyRef.nullable(),
  method: z.enum(PAYMENT_METHODS),
  amount: z.string(),
  /** Σ allocations. */
  allocated: z.string(),
  /** amount − allocated: an advance (0 for CREDIT_BALANCE, which is fully allocated). */
  unallocated: z.string(),
  reference: z.string().nullable(),
  status: z.enum(DOC_STATUSES),
});
export type PaymentListItem = z.infer<typeof paymentListItemSchema>;

export const paymentViewSchema = paymentListItemSchema.extend({
  note: z.string().nullable(),
  allocations: z.array(
    z.object({
      docType: z.enum(PAYMENT_DOC_TYPES),
      docId: z.string(),
      /** The document number, or "Opening payable". */
      no: z.string(),
      /** The document's date; null for the opening payable. */
      date: z.string().nullable(),
      amount: z.string(),
    }),
  ),
  void: z.object({ reason: z.string(), by: z.string(), at: z.string() }).nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type PaymentView = z.infer<typeof paymentViewSchema>;

// ---------- what a supplier can be paid against ----------
export const supplierDuesQuerySchema = z.object({ supplierId: objectIdSchema });
export type SupplierDuesQuery = z.infer<typeof supplierDuesQuerySchema>;

export const supplierDuesSchema = z.object({
  supplier: partyRef.extend({ isActive: z.boolean() }),
  /** What we owe now (ledger); below 0 when we have paid ahead. */
  balance: z.string(),
  /** Money paid and not allocated to an active purchase or the opening payable: usable as CREDIT_BALANCE. */
  advance: z.string(),
  /** Only after the opening balance is locked and while some of it is unpaid. */
  opening: z.object({ payable: z.string(), paid: z.string(), due: z.string() }).nullable(),
  /** Active purchases with something still due, oldest first. */
  purchases: z.array(
    z.object({
      id: z.string(),
      purchaseNo: z.string(),
      date: z.string(),
      supplierInvoiceNo: z.string().nullable(),
      total: z.string(),
      paidAmount: z.string(),
      due: z.string(),
    }),
  ),
});
export type SupplierDues = z.infer<typeof supplierDuesSchema>;
