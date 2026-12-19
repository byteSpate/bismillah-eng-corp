import { z } from 'zod';
import { bizDateSchema } from '@shared/dates';
import { GENDERS } from '../enums';
import { objectIdSchema } from './common';

/** Leave (prd.md FR-B5, schema.md §10 leaveTypes/leaveBalances/leaveRequests, app-flow.md §6.4). */
export const LEAVE_CODES = ['CASUAL', 'SICK', 'EARNED', 'MATERNITY', 'UNPAID'] as const;
export type LeaveCode = (typeof LEAVE_CODES)[number];

export const ACCRUAL_BASES = ['UPFRONT', 'PRO_RATED', 'EARNED_BY_DAYS_WORKED'] as const;
export type AccrualBasis = (typeof ACCRUAL_BASES)[number];
export const ACCRUAL_LABELS: Record<AccrualBasis, string> = {
  UPFRONT: 'Full quota on 1 January',
  PRO_RATED: 'Pro-rated by months employed',
  EARNED_BY_DAYS_WORKED: '1 day per 18 days worked',
};
/** Earned leave: one day per this many days worked (Bangladesh Labour Act). */
export const DAYS_WORKED_PER_EARNED_DAY = 18;

export const SESSIONS = ['FIRST_HALF', 'SECOND_HALF'] as const;
export type Session = (typeof SESSIONS)[number];

export const LEAVE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];

const halfDays = z.number().min(0).max(366).refine((v) => Number.isInteger(v * 2), 'Use whole or half days');

/** Settings → Leave types: everything but the code is editable (owner, 2026-12-19: seeded per the Labour Act). */
export const updateLeaveTypeSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name').max(60),
    isPaid: z.boolean(),
    annualQuota: halfDays,
    carryForwardPct: z.number().int().min(0).max(100),
    maxConsecutive: z.number().int().min(1).max(366).nullable(),
    allowsBackdating: z.boolean(),
    allowsHalfDay: z.boolean(),
    countsHolidays: z.boolean(),
    accrualBasis: z.enum(ACCRUAL_BASES),
    minServiceMonths: z.number().int().min(0).max(120),
    maxAccrual: halfDays.nullable(),
    genderRestriction: z.enum(GENDERS).nullable(),
    isActive: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateLeaveTypeInput = z.infer<typeof updateLeaveTypeSchema>;

export const leaveTypeViewSchema = z.object({
  id: z.string(),
  code: z.enum(LEAVE_CODES),
  name: z.string(),
  isPaid: z.boolean(),
  annualQuota: z.number(),
  carryForwardPct: z.number(),
  maxConsecutive: z.number().nullable(),
  allowsBackdating: z.boolean(),
  allowsHalfDay: z.boolean(),
  countsHolidays: z.boolean(),
  accrualBasis: z.enum(ACCRUAL_BASES),
  minServiceMonths: z.number(),
  maxAccrual: z.number().nullable(),
  genderRestriction: z.enum(GENDERS).nullable(),
  isActive: z.boolean(),
});
export type LeaveTypeView = z.infer<typeof leaveTypeViewSchema>;

const leaveDates = {
  leaveTypeId: objectIdSchema,
  startDate: bizDateSchema,
  endDate: bizDateSchema,
  startSession: z.enum(SESSIONS).default('FIRST_HALF'),
  endSession: z.enum(SESSIONS).default('SECOND_HALF'),
};
const datesInOrder = (v: { startDate: string; endDate: string; startSession: Session; endSession: Session }) =>
  v.endDate > v.startDate || (v.endDate === v.startDate && !(v.startSession === 'SECOND_HALF' && v.endSession === 'FIRST_HALF'));
const oneYear = (v: { startDate: string; endDate: string }) => v.startDate.slice(0, 4) === v.endDate.slice(0, 4);

export const leaveRequestInputSchema = z
  .object({ ...leaveDates, reason: z.string().trim().max(300).optional() })
  .refine(datesInOrder, { error: 'The end is before the start', path: ['endDate'] })
  .refine(oneYear, { error: 'Split leave that crosses the new year into two requests', path: ['endDate'] });
export type LeaveRequestInput = z.infer<typeof leaveRequestInputSchema>;
export type LeaveRequestFormInput = z.input<typeof leaveRequestInputSchema>;

/** GET /leave-requests/preview: the same checks as applying, without saving. */
export const leavePreviewQuerySchema = z
  .object(leaveDates)
  .refine(datesInOrder, { error: 'The end is before the start', path: ['endDate'] })
  .refine(oneYear, { error: 'Split leave that crosses the new year into two requests', path: ['endDate'] });
export const leavePreviewSchema = z.object({ chargedDays: z.number(), available: z.number().nullable(), year: z.number() });
export type LeavePreview = z.infer<typeof leavePreviewSchema>;

export const decideLeaveSchema = z.object({ note: z.string().trim().min(3, 'Say why (at least 3 characters)').max(300) });

export const leaveListQuerySchema = z.object({
  status: z.enum(LEAVE_STATUSES).optional(),
  employeeId: objectIdSchema.optional(),
  /** Requests overlapping this window. */
  from: bizDateSchema.optional(),
  to: bizDateSchema.optional(),
  mine: z.enum(['true']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type LeaveListQuery = z.infer<typeof leaveListQuerySchema>;

const employeeRef = z.object({ id: z.string(), code: z.string(), name: z.string() });
const typeRef = z.object({ id: z.string(), code: z.enum(LEAVE_CODES), name: z.string() });

export const leaveRequestViewSchema = z.object({
  id: z.string(),
  employee: employeeRef,
  leaveType: typeRef,
  startDate: z.string(),
  endDate: z.string(),
  startSession: z.enum(SESSIONS),
  endSession: z.enum(SESSIONS),
  chargedDays: z.number(),
  reason: z.string().nullable(),
  status: z.enum(LEAVE_STATUSES),
  decisionNote: z.string().nullable(),
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type LeaveRequestView = z.infer<typeof leaveRequestViewSchema>;

export const leaveBalanceQuerySchema = z.object({
  employeeId: objectIdSchema.optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});
export const leaveBalanceViewSchema = z.object({
  leaveType: typeRef.extend({ isPaid: z.boolean() }),
  year: z.number(),
  accrued: z.number(),
  carriedIn: z.number(),
  used: z.number(),
  pending: z.number(),
  /** null: unpaid leave has no limit. */
  available: z.number().nullable(),
});
export type LeaveBalanceView = z.infer<typeof leaveBalanceViewSchema>;

export const leaveCalendarQuerySchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Enter a month as YYYY-MM') });
