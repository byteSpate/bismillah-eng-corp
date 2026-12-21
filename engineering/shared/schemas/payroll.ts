import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { PAYMENT_METHODS } from '../enums';
import { moneySchema, toPaisa } from '../units';

/**
 * Payroll (prd.md FR-B6, schema.md §11, trd.md §6.4 Payroll). Admin only: no other role, page,
 * notification or file ever shows salary (FR-B6-01).
 */
export const COMPONENT_KINDS = ['ALLOWANCE', 'DEDUCTION'] as const;
export type ComponentKind = (typeof COMPONENT_KINDS)[number];
export const RUN_STATES = ['DRAFT', 'APPROVED', 'PAID'] as const;
export type RunState = (typeof RUN_STATES)[number];
/** Salary is paid out, never from a customer credit balance. */
export const SALARY_METHODS = PAYMENT_METHODS.filter((m) => m !== 'CREDIT_BALANCE');
export type SalaryMethod = (typeof SALARY_METHODS)[number];

export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Enter a month as YYYY-MM');

/** A signed amount, "-500.00" or "250": an adjustment can take pay down or up. */
export const signedMoneySchema = z
  .string()
  .trim()
  .regex(/^-?\d+(\.\d{1,2})?$/, 'Enter an amount with at most 2 decimal places')
  .transform((v) => (v.startsWith('-') ? -toPaisa(v.slice(1)) : toPaisa(v)));

const componentSchema = z.object({
  kind: z.enum(COMPONENT_KINDS),
  name: z.string().trim().min(1, 'Name it').max(60),
  amount: moneySchema,
});

export const salaryStructureInputSchema = z.object({
  basic: moneySchema.refine((v) => v > 0, 'Enter the basic pay'),
  effectiveFrom: bizDateSchema,
  components: z.array(componentSchema).max(20),
});
export type SalaryStructureInput = z.infer<typeof salaryStructureInputSchema>;
export type SalaryStructureFormInput = z.input<typeof salaryStructureInputSchema>;
export const employeeParamsSchema = z.object({ employeeId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') });

const employeeRef = z.object({ id: z.string(), code: z.string(), name: z.string(), designation: z.string() });
const componentView = z.object({ kind: z.enum(COMPONENT_KINDS), name: z.string(), amount: z.string() });

export const salaryStructureViewSchema = z.object({
  employee: employeeRef.extend({ isActive: z.boolean() }),
  structure: z
    .object({
      basic: z.string(),
      effectiveFrom: z.string(),
      components: z.array(componentView),
      gross: z.string(),
      net: z.string(),
      updatedAt: z.string(),
    })
    .nullable(),
});
export type SalaryStructureView = z.infer<typeof salaryStructureViewSchema>;

export const openRunSchema = z.object({ month: monthSchema });
export const runParamsSchema = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') });
export const lineParamsSchema = runParamsSchema.extend({ employeeId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') });
export const adjustLineSchema = z
  .object({ adjustment: signedMoneySchema, adjustmentNote: z.string().trim().max(200).optional() })
  .refine((v) => v.adjustment === 0 || (v.adjustmentNote ?? '').length >= 3, {
    path: ['adjustmentNote'],
    error: 'Say why (at least 3 characters)',
  });
export type AdjustLineInput = z.infer<typeof adjustLineSchema>;
export const markPaidSchema = z.object({ date: bizDateSchema, method: z.enum(SALARY_METHODS) });
export type MarkPaidInput = z.infer<typeof markPaidSchema>;

export const runLineViewSchema = z.object({
  employee: employeeRef,
  employedDays: z.number(),
  basic: z.string(),
  allowancesTotal: z.string(),
  deductionsTotal: z.string(),
  presentDays: z.number(),
  absentDays: z.number(),
  paidLeaveDays: z.number(),
  unpaidLeaveDays: z.number(),
  lateDays: z.number(),
  absenceDeduction: z.string(),
  adjustment: z.string(),
  adjustmentNote: z.string().nullable(),
  gross: z.string(),
  net: z.string(),
  components: z.array(componentView),
});
export type RunLineView = z.infer<typeof runLineViewSchema>;

export const runSummarySchema = z.object({
  id: z.string(),
  month: z.string(),
  state: z.enum(RUN_STATES),
  workingDays: z.number(),
  daysInMonth: z.number(),
  lineCount: z.number(),
  totalNet: z.string(),
  approvedAt: z.string().nullable(),
  paidAt: z.string().nullable(),
  expenseNo: z.string().nullable(),
});
export type RunSummary = z.infer<typeof runSummarySchema>;

export const runViewSchema = runSummarySchema.extend({
  lines: z.array(runLineViewSchema),
  /** Self check-ins still waiting for approval this month (they count as present). */
  pendingApprovals: z.number(),
  /** Employed this month but left out: no salary structure. */
  skipped: z.array(employeeRef),
  paid: z.object({ date: z.string(), method: z.enum(SALARY_METHODS) }).nullable(),
});
export type RunView = z.infer<typeof runViewSchema>;
