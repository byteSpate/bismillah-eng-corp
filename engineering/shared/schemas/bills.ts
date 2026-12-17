/**
 * Supplier bills: what we must pay (prd.md FR-B2-02…04; schema.md §9 bills; trd.md §6.4 `/bills`;
 * app-flow.md §5.2 step 2). From a PO issued (lines pre-filled, no more than is left to bill) or
 * standalone. Saving posts a BILL credit to the supplier's ledger. Admin only (`eng.manage`).
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { DOC_STATUSES, PAYMENT_STATUSES } from '../enums';
import { moneySchema, qtySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';
import { fileInfoSchema } from './customer-orders';

export const MAX_BILL_LINES = 200;
export const MAX_BILL_ATTACHMENTS = 10;

export const billLineInputSchema = z.object({
  /** A line of the PO issued this bill is for. */
  vendorOrderLineId: objectIdSchema.nullish(),
  description: z.string().trim().min(1, 'Describe the item').max(300),
  qty: qtySchema.refine((v) => v > 0, 'Enter a quantity above 0'),
  rate: moneySchema,
});

export const createBillSchema = z
  .object({
    supplierId: objectIdSchema,
    vendorOrderId: objectIdSchema.nullish(),
    /** The customer job this cost belongs to; defaults to the PO's job. */
    orderId: objectIdSchema.nullish(),
    supplierBillNo: z
      .string()
      .trim()
      .max(60)
      .nullish()
      .transform((v) => (v ? v : null)),
    date: bizDateSchema,
    dueDate: bizDateSchema.nullish(),
    lines: z.array(billLineInputSchema).min(1, 'Add at least one line').max(MAX_BILL_LINES, `At most ${String(MAX_BILL_LINES)} lines in one bill`),
    vatAmount: moneySchema.default(0),
  })
  .superRefine((v, ctx) => {
    if (v.dueDate && v.dueDate < v.date) ctx.addIssue({ code: 'custom', path: ['dueDate'], message: 'The due date is before the bill date' });
    v.lines.forEach((l, i) => {
      if (l.vendorOrderLineId && !v.vendorOrderId) ctx.addIssue({ code: 'custom', path: ['lines', i, 'vendorOrderLineId'], message: 'Pick the PO issued first' });
    });
    const ids = v.lines.map((l) => l.vendorOrderLineId).filter((id) => id);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'A PO line is in the list twice' });
  });
export type CreateBillInput = z.infer<typeof createBillSchema>;
export type CreateBillFormInput = z.input<typeof createBillSchema>;

export const billVoidSchema = z.object({ reason: z.string().trim().min(3, 'Say why, in a few words').max(300) });
export type BillVoidInput = z.infer<typeof billVoidSchema>;

export const billListQuerySchema = listQuerySchema
  .extend({
    supplierId: objectIdSchema.optional(),
    vendorOrderId: objectIdSchema.optional(),
    orderId: objectIdSchema.optional(),
    paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
    status: z.enum(DOC_STATUSES).optional(),
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { error: 'The start date is after the end date', path: ['to'] });
export type BillListQuery = z.infer<typeof billListQuerySchema>;

export const billListItemSchema = z.object({
  id: z.string(),
  billNo: z.string(),
  supplierBillNo: z.string().nullable(),
  date: z.string(),
  dueDate: z.string().nullable(),
  supplier: z.object({ id: z.string(), code: z.string(), name: z.string() }),
  vendorOrder: z.object({ id: z.string(), poNo: z.string() }).nullable(),
  order: z.object({ id: z.string(), orderNo: z.string(), title: z.string() }).nullable(),
  total: z.string(),
  paidAmount: z.string(),
  due: z.string(),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  status: z.enum(DOC_STATUSES),
  createdBy: z.string().nullable(),
});
export type BillListItem = z.infer<typeof billListItemSchema>;

export const billViewSchema = billListItemSchema.extend({
  lines: z.array(z.object({ id: z.string(), vendorOrderLineId: z.string().nullable(), description: z.string(), qty: z.string(), rate: z.string(), amount: z.string() })),
  subtotal: z.string(),
  vatAmount: z.string(),
  attachments: z.array(fileInfoSchema),
  void: z.object({ reason: z.string(), by: z.string(), at: z.string() }).nullable(),
  createdAt: z.string(),
});
export type BillView = z.infer<typeof billViewSchema>;
