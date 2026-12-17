/**
 * Engineering payments (prd.md FR-B1-06, FR-B2-03, FR-B7-02; schema.md §6 payments; trd.md §6.4
 * `/payments`). In from customers (`EMR-…`): against engineering invoices and the opening due; the
 * rest is customer credit. Out to suppliers (`EPV-…`): against bills and the opening payable; the
 * rest is a supplier advance. CREDIT_BALANCE uses that credit or advance instead of new money.
 * Admin only.
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { DOC_STATUSES, PARTY_TYPES, PAYMENT_DIRECTIONS, PAYMENT_DOC_TYPES, PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentMethod } from '../enums';
import { moneySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

export const SUPPLIER_METHOD_LABELS: Record<PaymentMethod, string> = { ...PAYMENT_METHOD_LABELS, CREDIT_BALANCE: 'Supplier advance' };
export const CUSTOMER_METHOD_LABELS: Record<PaymentMethod, string> = { ...PAYMENT_METHOD_LABELS, CREDIT_BALANCE: 'Customer credit' };
export const SUPPLIER_PAYMENT_DOC_TYPES = ['BILL', 'OPENING'] as const;
export const CUSTOMER_PAYMENT_DOC_TYPES = ['ENG_INVOICE', 'OPENING'] as const;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/** Rows left at 0 are dropped, so a form can send a row per open item. */
const allocations = <T extends readonly [string, ...string[]]>(types: T) =>
  z
    .array(z.object({ docType: z.enum(types), docId: objectIdSchema, amount: moneySchema }))
    .max(500)
    .transform((list) => list.filter((a) => a.amount > 0));

function checkAllocations(what: string, rest: string) {
  return (p: { method: PaymentMethod; amount: number; allocations: { docType: string; docId: string; amount: number }[] }, ctx: z.RefinementCtx) => {
    const keys = p.allocations.map((a) => `${a.docType}:${a.docId}`);
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({ code: 'custom', path: ['allocations'], message: `${what} is in the list twice` });
      return;
    }
    const allocated = p.allocations.reduce((s, a) => s + a.amount, 0);
    if (allocated > p.amount) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'The amounts allocated add up to more than the payment' });
    else if (p.method === 'CREDIT_BALANCE' && allocated !== p.amount) ctx.addIssue({ code: 'custom', path: ['amount'], message: `Put all of the ${rest} used against what is owed` });
  };
}

const common = {
  date: bizDateSchema,
  method: z.enum(PAYMENT_METHODS),
  amount: moneySchema.refine((v) => v > 0, 'Enter an amount above 0'),
  reference: optionalText(100),
  note: optionalText(300),
};

/** Money paid to a supplier or subcontractor (FR-B2-03): against bills and the opening payable. */
export const createPaymentSchema = z
  .object({ direction: z.literal('OUT'), supplierId: objectIdSchema, ...common, allocations: allocations(SUPPLIER_PAYMENT_DOC_TYPES) })
  .superRefine(checkAllocations('A bill', 'advance'));
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export type CreatePaymentFormInput = z.input<typeof createPaymentSchema>;

/** Money from a customer (FR-B1-06): against engineering invoices and the opening due. */
export const createReceiptSchema = z
  .object({ direction: z.literal('IN'), customerId: objectIdSchema, ...common, allocations: allocations(CUSTOMER_PAYMENT_DOC_TYPES) })
  .superRefine(checkAllocations('An invoice', 'credit'));
export type CreateReceiptInput = z.infer<typeof createReceiptSchema>;
export type CreateReceiptFormInput = z.input<typeof createReceiptSchema>;

/** The client's form for either direction; the page adds `direction` and the party id when sending. */
export const paymentFormSchema = z
  .object({ ...common, allocations: allocations(PAYMENT_DOC_TYPES) })
  .superRefine(checkAllocations('A document', 'advance or credit'));
export type PaymentFormInput = z.input<typeof paymentFormSchema>;
export type PaymentFormValues = z.output<typeof paymentFormSchema>;

/** POST /payments takes either, by `direction`. */
export const paymentInputSchema = z.discriminatedUnion('direction', [createPaymentSchema, createReceiptSchema]);
export type PaymentInput = z.infer<typeof paymentInputSchema>;

export const paymentVoidSchema = z.object({ reason: z.string().trim().min(3, 'Say why, in a few words').max(300) });
export type PaymentVoidInput = z.infer<typeof paymentVoidSchema>;

// ---------- reading ----------
export const paymentListQuerySchema = listQuerySchema
  .extend({
    direction: z.enum(PAYMENT_DIRECTIONS).default('IN'),
    supplierId: objectIdSchema.optional(),
    customerId: objectIdSchema.optional(),
    method: z.enum(PAYMENT_METHODS).optional(),
    status: z.enum(DOC_STATUSES).optional(),
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { error: 'The start date is after the end date', path: ['to'] });
export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;

const partyRef = z.object({ id: z.string(), code: z.string(), name: z.string() });

export const paymentListItemSchema = z.object({
  id: z.string(),
  paymentNo: z.string(),
  date: z.string(),
  direction: z.enum(PAYMENT_DIRECTIONS),
  partyType: z.enum(PARTY_TYPES),
  party: partyRef,
  method: z.enum(PAYMENT_METHODS),
  amount: z.string(),
  allocated: z.string(),
  /** amount − allocated: an advance or credit (0 for CREDIT_BALANCE). */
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
      /** The invoice or bill number, or "Opening due" / "Opening payable". */
      no: z.string(),
      date: z.string().nullable(),
      amount: z.string(),
    }),
  ),
  void: z.object({ reason: z.string(), by: z.string(), at: z.string() }).nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type PaymentView = z.infer<typeof paymentViewSchema>;

// ---------- what can be paid ----------
export const supplierDuesQuerySchema = z.object({ supplierId: objectIdSchema });
export const customerDuesQuerySchema = z.object({ customerId: objectIdSchema });

export const supplierDuesSchema = z.object({
  supplier: partyRef.extend({ isActive: z.boolean() }),
  /** What we owe now (ledger); below 0 when we have paid ahead. */
  balance: z.string(),
  /** Money paid and not allocated: usable as CREDIT_BALANCE. */
  advance: z.string(),
  /** Only after the opening balance is locked and while some of it is unpaid. */
  opening: z.object({ payable: z.string(), paid: z.string(), due: z.string() }).nullable(),
  /** Active bills with something still due, oldest first. */
  bills: z.array(
    z.object({ id: z.string(), billNo: z.string(), supplierBillNo: z.string().nullable(), date: z.string(), total: z.string(), paidAmount: z.string(), due: z.string() }),
  ),
});
export type SupplierDues = z.infer<typeof supplierDuesSchema>;

export const customerDuesSchema = z.object({
  customer: partyRef.extend({ phone: z.string().nullable(), isActive: z.boolean() }),
  /** What they owe now (ledger); below 0 when they have credit. */
  balance: z.string(),
  /** Money received and not allocated: usable as CREDIT_BALANCE. */
  credit: z.string(),
  opening: z.object({ due: z.string(), paid: z.string(), left: z.string() }).nullable(),
  /** Active invoices with something still due, oldest first. */
  invoices: z.array(
    z.object({
      id: z.string(),
      invoiceNo: z.string(),
      date: z.string(),
      order: z.object({ id: z.string(), orderNo: z.string(), title: z.string() }),
      total: z.string(),
      paidAmount: z.string(),
      due: z.string(),
    }),
  ),
});
export type CustomerDues = z.infer<typeof customerDuesSchema>;
