/**
 * PO received and direct jobs (prd.md FR-B1-01…03, FR-B1-07; schema.md §9 customerOrders;
 * trd.md §6.4 `/customer-orders`). Admin only (`eng.manage`).
 * Lines are GOODS (an Engineering product; description and unit come from it) or SERVICE (free text).
 * After the first delivery or invoice only the note can change (app-flow.md §5.1).
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { DOC_STATUSES, ORDER_KINDS, ORDER_LINE_TYPES, ORDER_STATES } from '../enums';
import { moneySchema, qtySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

export const MAX_ORDER_LINES = 200;
export const MAX_ORDER_ATTACHMENTS = 10;

const blankToNull = (v: string | null | undefined): string | null | undefined => (v === '' ? null : v);
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform(blankToNull);

export const orderLineInputSchema = z
  .object({
    lineType: z.enum(ORDER_LINE_TYPES),
    productId: objectIdSchema.nullish(),
    /** SERVICE: required. GOODS: optional; the product's name is used when blank. */
    description: z.string().trim().max(300).optional(),
    /** SERVICE: required, e.g. "job" or "sq ft". GOODS: the product's unit is used. */
    unitLabel: z.string().trim().max(20).optional(),
    qty: qtySchema.refine((v) => v > 0, 'Enter a quantity above 0'),
    rate: moneySchema,
  })
  .superRefine((l, ctx) => {
    if (l.lineType === 'GOODS' && !l.productId) ctx.addIssue({ code: 'custom', path: ['productId'], message: 'Pick a product' });
    if (l.lineType === 'SERVICE') {
      if (!l.description) ctx.addIssue({ code: 'custom', path: ['description'], message: 'Describe the service' });
      if (!l.unitLabel) ctx.addIssue({ code: 'custom', path: ['unitLabel'], message: 'Enter a unit, e.g. job' });
    }
  });
export type OrderLineInput = z.infer<typeof orderLineInputSchema>;
export type OrderLineFormInput = z.input<typeof orderLineInputSchema>;

const orderFields = {
  kind: z.enum(ORDER_KINDS),
  customerPoNo: optionalText(60),
  poDate: bizDateSchema.nullish(),
  customerId: objectIdSchema,
  title: z.string().trim().min(1, 'Enter a title, e.g. the site or the work').max(200),
  siteAddress: optionalText(300),
  deliveryDate: bizDateSchema.nullish(),
  note: optionalText(500),
  lines: z
    .array(orderLineInputSchema)
    .min(1, 'Add at least one line')
    .max(MAX_ORDER_LINES, `At most ${String(MAX_ORDER_LINES)} lines in one order`),
};

/** A PO needs the customer's PO number and date; a direct job has neither. */
function poRules(v: { kind?: string; customerPoNo?: string | null; poDate?: string | null }, ctx: z.RefinementCtx): void {
  if (v.kind === 'PO') {
    if (!v.customerPoNo) ctx.addIssue({ code: 'custom', path: ['customerPoNo'], message: "Enter the customer's PO number" });
    if (!v.poDate) ctx.addIssue({ code: 'custom', path: ['poDate'], message: 'Enter the PO date' });
  }
}

export const createCustomerOrderSchema = z.object(orderFields).superRefine(poRules);
export type CreateCustomerOrderInput = z.infer<typeof createCustomerOrderSchema>;
export type CreateCustomerOrderFormInput = z.input<typeof createCustomerOrderSchema>;

/** Before any delivery or invoice: the whole order again. After: `{ note }` only (409 otherwise). */
export const updateCustomerOrderSchema = z
  .object(orderFields)
  .partial()
  .superRefine(poRules)
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateCustomerOrderInput = z.infer<typeof updateCustomerOrderSchema>;

export const customerOrderListQuerySchema = listQuerySchema.extend({
  customerId: objectIdSchema.optional(),
  state: z.enum(ORDER_STATES).optional(),
  kind: z.enum(ORDER_KINDS).optional(),
});
export type CustomerOrderListQuery = z.infer<typeof customerOrderListQuerySchema>;

export const customerOrderListItemSchema = z.object({
  id: z.string(),
  orderNo: z.string(),
  kind: z.enum(ORDER_KINDS),
  customerPoNo: z.string().nullable(),
  poDate: z.string().nullable(),
  customer: z.object({ id: z.string(), code: z.string(), name: z.string() }),
  title: z.string(),
  deliveryDate: z.string().nullable(),
  subtotal: z.string(),
  state: z.enum(ORDER_STATES),
  status: z.enum(DOC_STATUSES),
  createdAt: z.string(),
});
export type CustomerOrderListItem = z.infer<typeof customerOrderListItemSchema>;

export const fileInfoSchema = z.object({ id: z.string(), originalName: z.string(), mimeType: z.string(), size: z.number().int() });
export type FileInfo = z.infer<typeof fileInfoSchema>;

export const customerOrderLineViewSchema = z.object({
  id: z.string(),
  lineType: z.enum(ORDER_LINE_TYPES),
  product: z.object({ id: z.string(), code: z.string(), name: z.string(), allowDecimals: z.boolean() }).nullable(),
  description: z.string(),
  unitLabel: z.string(),
  qty: z.string(),
  rate: z.string(),
  amount: z.string(),
  /** GOODS only; services are never delivered. */
  deliveredQty: z.string(),
  remainingQty: z.string(),
  invoicedQty: z.string(),
});
export type CustomerOrderLineView = z.infer<typeof customerOrderLineViewSchema>;

export const customerOrderViewSchema = customerOrderListItemSchema.extend({
  siteAddress: z.string().nullable(),
  note: z.string().nullable(),
  lines: z.array(customerOrderLineViewSchema),
  attachments: z.array(fileInfoSchema),
  /** False once anything is delivered or invoiced: then only the note can change. */
  editable: z.boolean(),
  createdBy: z.string().nullable(),
});
export type CustomerOrderView = z.infer<typeof customerOrderViewSchema>;
