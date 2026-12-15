/**
 * Payments (schema.md §6, trd.md §6.4 `/payments`, app-flow.md §4.2a and §4.4). Out to suppliers
 * (M1): against purchases and the opening payable, advances (money left unallocated), and using an
 * advance (method CREDIT_BALANCE). In from customers (M2): against sales and the opening due, the
 * rest is customer credit, used the same way.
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
/** On customer payments CREDIT_BALANCE means using the customer's credit. */
export const CUSTOMER_METHOD_LABELS: Record<PaymentMethod, string> = {
  ...PAYMENT_METHOD_LABELS,
  CREDIT_BALANCE: 'Customer credit',
};
export const CUSTOMER_PAYMENT_DOC_TYPES = ['SALE', 'EXCHANGE', 'OPENING'] as const satisfies readonly (typeof PAYMENT_DOC_TYPES)[number][];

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

/** A payment in from a customer (FR-A4-06): allocated to sales and/or the opening due; the rest is credit. */
export const createReceiptSchema = z
  .object({
    direction: z.literal('IN'),
    customerId: objectIdSchema,
    date: bizDateSchema,
    method: z.enum(PAYMENT_METHODS),
    amount: moneySchema.refine((v) => v > 0, 'Enter an amount above 0'),
    reference: optionalText(100),
    note: optionalText(300),
    allocations: z
      .array(z.object({ docType: z.enum(CUSTOMER_PAYMENT_DOC_TYPES), docId: objectIdSchema, amount: moneySchema }))
      .max(500)
      .transform((list) => list.filter((a) => a.amount > 0)),
  })
  .superRefine((p, ctx) => {
    const keys = p.allocations.map((a) => `${a.docType}:${a.docId}`);
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({ code: 'custom', path: ['allocations'], message: 'A sale is in the list twice' });
      return;
    }
    const allocated = p.allocations.reduce((s, a) => s + a.amount, 0);
    if (allocated > p.amount) {
      ctx.addIssue({ code: 'custom', path: ['amount'], message: 'The amounts against sales add up to more than the payment' });
    } else if (p.method === 'CREDIT_BALANCE' && allocated !== p.amount) {
      ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Put all of the credit used against sales or the opening due' });
    }
  });
export type CreateReceiptInput = z.infer<typeof createReceiptSchema>;
export type CreateReceiptFormInput = z.input<typeof createReceiptSchema>;

/** POST /payments takes either, by `direction`. */
export const paymentInputSchema = z.discriminatedUnion('direction', [createPaymentSchema, createReceiptSchema]);
export type PaymentInput = z.infer<typeof paymentInputSchema>;

// ---------- reading ----------
export const paymentListQuerySchema = listQuerySchema
  .extend({
    /** OUT (supplier vouchers) unless asked; Showroom staff may list IN only. */
    direction: z.enum(PAYMENT_DIRECTIONS).default('OUT'),
    supplierId: objectIdSchema.optional(),
    customerId: objectIdSchema.optional(),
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
      /** The document number, or "Opening payable" / "Opening due". */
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

// ---------- what a customer can pay against ----------
export const customerDuesQuerySchema = z.object({ customerId: objectIdSchema });
export type CustomerDuesQuery = z.infer<typeof customerDuesQuerySchema>;

export const customerDuesSchema = z.object({
  customer: partyRef.extend({ phone: z.string().nullable(), isActive: z.boolean() }),
  /** What they owe now (ledger); below 0 when they have credit. */
  balance: z.string(),
  /** Money paid and not allocated to an active sale or the opening due: usable as CREDIT_BALANCE. */
  credit: z.string(),
  /** Only after the opening balance is locked and while some of it is unpaid. */
  opening: z.object({ due: z.string(), paid: z.string(), left: z.string() }).nullable(),
  /** Active sales with something still due, oldest first. */
  sales: z.array(z.object({ id: z.string(), saleNo: z.string(), date: z.string(), total: z.string(), paidAmount: z.string(), due: z.string() })),
  /** Active exchanges where the customer still owes part of the difference, oldest first. */
  exchanges: z.array(z.object({ id: z.string(), exchangeNo: z.string(), date: z.string(), total: z.string(), paidAmount: z.string(), due: z.string() })),
});
export type CustomerDues = z.infer<typeof customerDuesSchema>;
