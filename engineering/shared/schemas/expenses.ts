import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { DOC_STATUSES, PAYMENT_METHODS } from '../enums';
import { moneySchema } from '../units';
import { listQuerySchema, objectIdSchema } from './common';

/** Expenses (schema.md §8, trd.md §6.4): Admin only in Engineering. Money leaves the firm, so no "credit balance". */
export const EXPENSE_METHODS = PAYMENT_METHODS.filter((m) => m !== 'CREDIT_BALANCE');
export type ExpenseMethod = (typeof EXPENSE_METHODS)[number];

const name = z.string().trim().min(1, 'Enter a name').max(60, 'At most 60 characters');
export const categoryInputSchema = z.object({ name });
export type CategoryInput = z.infer<typeof categoryInputSchema>;
export const categoryUpdateSchema = z
  .object({ name, isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type CategoryUpdate = z.infer<typeof categoryUpdateSchema>;
export const categoryViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  isSystem: z.boolean(),
  isActive: z.boolean(),
});
export type CategoryView = z.infer<typeof categoryViewSchema>;

export const expenseInputSchema = z.object({
  date: bizDateSchema,
  categoryId: objectIdSchema,
  amount: moneySchema.refine((v) => v > 0, 'Enter an amount above 0'),
  method: z.enum(EXPENSE_METHODS),
  note: z.string().trim().max(300).optional(),
});
export type ExpenseInput = z.infer<typeof expenseInputSchema>;
export type ExpenseFormInput = z.input<typeof expenseInputSchema>;

export const expenseVoidSchema = z.object({
  reason: z.string().trim().min(3, 'Say why, in a few words').max(300),
});
export type ExpenseVoidInput = z.infer<typeof expenseVoidSchema>;

export const expenseListQuerySchema = listQuerySchema.extend({
  categoryId: objectIdSchema.optional(),
  method: z.enum(PAYMENT_METHODS).optional(),
  status: z.enum(DOC_STATUSES).optional(),
  from: bizDateSchema.optional(),
  to: bizDateSchema.optional(),
});
export type ExpenseListQuery = z.infer<typeof expenseListQuerySchema>;

export const expenseViewSchema = z.object({
  id: z.string(),
  expenseNo: z.string(),
  date: z.string(),
  category: z.object({ id: z.string(), name: z.string(), isSystem: z.boolean() }),
  amount: z.string(),
  method: z.enum(PAYMENT_METHODS),
  note: z.string().nullable(),
  /** Set when payroll posted it (mark paid): the month, e.g. "2026-11". */
  payrollRun: z.object({ id: z.string(), month: z.string() }).nullable(),
  status: z.enum(DOC_STATUSES),
  void: z.object({ reason: z.string(), by: z.string(), at: z.string() }).nullable(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type ExpenseView = z.infer<typeof expenseViewSchema>;
