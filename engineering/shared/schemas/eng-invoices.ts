/**
 * Engineering invoices (prd.md FR-B1-05, schema.md §9 engInvoices, trd.md §6.4 `/eng-invoices`).
 * Built from one or more un-invoiced challans of one order (goods at the order's rate) and/or service
 * lines (an order SERVICE line, or an extra service), then discount and VAT (no income tax or AIT).
 * Saving posts an ENG_INVOICE debit to the customer's ledger. Admin only (`eng.manage`).
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { DOC_STATUSES, ORDER_LINE_TYPES, PAYMENT_STATUSES } from '../enums';
import { moneySchema, qtySchema, rateSchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

export const MAX_INVOICE_CHALLANS = 50;
export const MAX_INVOICE_SERVICE_LINES = 100;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const invoiceServiceLineInputSchema = z.object({
  /** A SERVICE line of the order; left out for an extra service that isn't on the order. */
  orderLineId: objectIdSchema.nullish(),
  description: z.string().trim().min(1, 'Describe the service').max(300),
  unitLabel: z.string().trim().min(1, 'Enter a unit, e.g. job').max(20),
  qty: qtySchema.refine((v) => v > 0, 'Enter a quantity above 0'),
  rate: moneySchema,
});

export const createEngInvoiceSchema = z
  .object({
    orderId: objectIdSchema,
    date: bizDateSchema,
    dueDate: bizDateSchema.nullish(),
    challanIds: z
      .array(objectIdSchema)
      .max(MAX_INVOICE_CHALLANS, `At most ${String(MAX_INVOICE_CHALLANS)} challans in one invoice`)
      .refine((ids) => new Set(ids).size === ids.length, 'A challan is in the list twice')
      .default([]),
    serviceLines: z
      .array(invoiceServiceLineInputSchema)
      .max(MAX_INVOICE_SERVICE_LINES, `At most ${String(MAX_INVOICE_SERVICE_LINES)} service lines in one invoice`)
      .default([]),
    discount: moneySchema.default(0),
    vatRate: rateSchema,
    note: optionalText(500),
  })
  .superRefine((v, ctx) => {
    if (v.challanIds.length + v.serviceLines.length === 0) ctx.addIssue({ code: 'custom', path: ['challanIds'], message: 'Pick a challan or add a service line' });
    if (v.dueDate && v.dueDate < v.date) ctx.addIssue({ code: 'custom', path: ['dueDate'], message: 'The due date is before the invoice date' });
    const ids = v.serviceLines.map((l) => l.orderLineId).filter((id) => id);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', path: ['serviceLines'], message: 'An order line is in the list twice' });
  });
export type CreateEngInvoiceInput = z.infer<typeof createEngInvoiceSchema>;
export type CreateEngInvoiceFormInput = z.input<typeof createEngInvoiceSchema>;

export const engInvoiceVoidSchema = z.object({ reason: z.string().trim().min(3, 'Say why, in a few words').max(300) });
export type EngInvoiceVoidInput = z.infer<typeof engInvoiceVoidSchema>;

export const engInvoiceListQuerySchema = listQuerySchema
  .extend({
    orderId: objectIdSchema.optional(),
    customerId: objectIdSchema.optional(),
    paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
    status: z.enum(DOC_STATUSES).optional(),
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { error: 'The start date is after the end date', path: ['to'] });
export type EngInvoiceListQuery = z.infer<typeof engInvoiceListQuerySchema>;

export const engInvoiceListItemSchema = z.object({
  id: z.string(),
  invoiceNo: z.string(),
  date: z.string(),
  dueDate: z.string().nullable(),
  order: z.object({ id: z.string(), orderNo: z.string(), customerPoNo: z.string().nullable(), title: z.string() }),
  customer: z.object({ id: z.string(), code: z.string(), name: z.string() }),
  total: z.string(),
  paidAmount: z.string(),
  due: z.string(),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  status: z.enum(DOC_STATUSES),
  createdBy: z.string().nullable(),
});
export type EngInvoiceListItem = z.infer<typeof engInvoiceListItemSchema>;

export const engInvoiceLineViewSchema = z.object({
  id: z.string(),
  lineType: z.enum(ORDER_LINE_TYPES),
  orderLineId: z.string().nullable(),
  challan: z.object({ id: z.string(), challanNo: z.string() }).nullable(),
  description: z.string(),
  unitLabel: z.string(),
  qty: z.string(),
  rate: z.string(),
  amount: z.string(),
});
export type EngInvoiceLineView = z.infer<typeof engInvoiceLineViewSchema>;

export const engInvoiceViewSchema = engInvoiceListItemSchema.extend({
  lines: z.array(engInvoiceLineViewSchema),
  challans: z.array(z.object({ id: z.string(), challanNo: z.string(), date: z.string() })),
  subtotal: z.string(),
  discount: z.string(),
  /** Percent, e.g. "15" or "7.5". */
  vatRate: z.string(),
  vatAmount: z.string(),
  note: z.string().nullable(),
  void: z.object({ reason: z.string(), by: z.string(), at: z.string() }).nullable(),
  createdAt: z.string(),
});
export type EngInvoiceView = z.infer<typeof engInvoiceViewSchema>;
