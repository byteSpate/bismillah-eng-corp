/**
 * Challans: goods delivered against a customer order (schema.md §9 challans, trd.md §5.10 and §6.4
 * `/challans`, FR-B1-04). Saving takes the goods out of Engineering stock (CHALLAN_OUT) and adds to
 * the order lines' delivered quantity; a void puts them back. Challans carry no prices: the invoice does.
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { DOC_STATUSES } from '../enums';
import { qtySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

export const MAX_CHALLAN_LINES = 200;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const challanLineInputSchema = z.object({
  orderLineId: objectIdSchema,
  qty: qtySchema.refine((v) => v > 0, 'Enter a quantity above 0'),
});

export const createChallanSchema = z.object({
  orderId: objectIdSchema,
  date: bizDateSchema,
  deliveryAddress: optionalText(300),
  receivedByName: optionalText(120),
  vehicleNo: optionalText(40),
  lines: z
    .array(challanLineInputSchema)
    .min(1, 'Deliver at least one line')
    .max(MAX_CHALLAN_LINES, `At most ${String(MAX_CHALLAN_LINES)} lines in one challan`)
    .refine((lines) => new Set(lines.map((l) => l.orderLineId)).size === lines.length, 'An order line is in the list twice'),
});
export type CreateChallanInput = z.infer<typeof createChallanSchema>;
export type CreateChallanFormInput = z.input<typeof createChallanSchema>;

export const challanVoidSchema = z.object({ reason: z.string().trim().min(3, 'Say why, in a few words').max(300) });
export type ChallanVoidInput = z.infer<typeof challanVoidSchema>;

export const challanListQuerySchema = listQuerySchema
  .extend({
    orderId: objectIdSchema.optional(),
    customerId: objectIdSchema.optional(),
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
    status: z.enum(DOC_STATUSES).optional(),
    /** `false`: only challans not yet on an invoice (what an invoice can still take). */
    invoiced: z.enum(['true', 'false']).optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { error: 'The start date is after the end date', path: ['to'] });
export type ChallanListQuery = z.infer<typeof challanListQuerySchema>;

export const challanListItemSchema = z.object({
  id: z.string(),
  challanNo: z.string(),
  date: z.string(),
  order: z.object({ id: z.string(), orderNo: z.string(), customerPoNo: z.string().nullable(), title: z.string() }),
  customer: z.object({ id: z.string(), code: z.string(), name: z.string() }),
  lineCount: z.number().int(),
  /** Set once the challan is on an invoice (built next). */
  invoiced: z.boolean(),
  status: z.enum(DOC_STATUSES),
  createdBy: z.string().nullable(),
});
export type ChallanListItem = z.infer<typeof challanListItemSchema>;

export const challanLineViewSchema = z.object({
  orderLineId: z.string(),
  product: z.object({ id: z.string(), code: z.string(), name: z.string() }),
  description: z.string(),
  unitLabel: z.string(),
  qty: z.string(),
  /** Admin only, like every Engineering stock value: avgCost at save (cost of challan goods). */
  unitCost: z.string(),
  value: z.string(),
});
export type ChallanLineView = z.infer<typeof challanLineViewSchema>;

export const challanViewSchema = challanListItemSchema.extend({
  deliveryAddress: z.string().nullable(),
  receivedByName: z.string().nullable(),
  vehicleNo: z.string().nullable(),
  lines: z.array(challanLineViewSchema),
  /** Cost of the goods on this challan, money. */
  costValue: z.string(),
  void: z.object({ reason: z.string(), by: z.string(), at: z.string() }).nullable(),
  createdAt: z.string(),
});
export type ChallanView = z.infer<typeof challanViewSchema>;
