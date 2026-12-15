/**
 * Cash refunds (prd.md FR-A5-04, schema.md §5 refunds, trd.md §6.4, app-flow.md §4.6). Staff request
 * (from an exchange, or from credit a customer already holds); only Admin approves, which pays the
 * money out (a voucher), or rejects, which leaves it as the customer's credit.
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { CASH_PAYMENT_METHODS, PAYMENT_METHODS, REFUND_STATUSES } from '../enums';
import { moneySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const reasonSchema = z.string().trim().min(3, 'Say why, in a few words').max(300);

/** POST /refunds: paying out credit the customer already holds (up to that credit). */
export const createRefundSchema = z.object({
  customerId: objectIdSchema,
  amount: moneySchema.refine((v) => v > 0, 'Enter an amount above 0'),
  reason: reasonSchema,
});
export type CreateRefundInput = z.infer<typeof createRefundSchema>;
export type CreateRefundFormInput = z.input<typeof createRefundSchema>;

export const approveRefundSchema = z.object({
  method: z.enum(CASH_PAYMENT_METHODS),
  reference: optionalText(100),
  /** The voucher's date: today unless given. */
  date: bizDateSchema.nullish(),
});
export type ApproveRefundInput = z.infer<typeof approveRefundSchema>;

export const rejectRefundSchema = z.object({ note: reasonSchema });
export type RejectRefundInput = z.infer<typeof rejectRefundSchema>;

export const refundListQuerySchema = listQuerySchema.extend({
  status: z.enum(REFUND_STATUSES).optional(),
  customerId: objectIdSchema.optional(),
});
export type RefundListQuery = z.infer<typeof refundListQuerySchema>;

export const refundListItemSchema = z.object({
  id: z.string(),
  refundNo: z.string(),
  customer: z.object({ id: z.string(), code: z.string(), name: z.string(), phone: z.string().nullable() }),
  exchange: z.object({ id: z.string(), exchangeNo: z.string() }).nullable(),
  amount: z.string(),
  reason: z.string(),
  status: z.enum(REFUND_STATUSES),
  requestedBy: z.string().nullable(),
  createdAt: z.string(),
});
export type RefundListItem = z.infer<typeof refundListItemSchema>;

export const refundViewSchema = refundListItemSchema.extend({
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  payment: z
    .object({ id: z.string(), paymentNo: z.string(), date: z.string(), method: z.enum(PAYMENT_METHODS), reference: z.string().nullable() })
    .nullable(),
});
export type RefundView = z.infer<typeof refundViewSchema>;
