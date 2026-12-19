import { z } from 'zod';
import { bizDateSchema } from '@shared/dates';
import { objectIdSchema } from './common';

/** Attendance (prd.md FR-B4, schema.md §10 attendance, trd.md §6.4 HR). */
export const ATTENDANCE_STATUSES = ['PRESENT', 'LATE', 'ABSENT', 'ON_LEAVE', 'HOLIDAY', 'WEEKEND'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  PRESENT: 'Present',
  LATE: 'Late',
  ABSENT: 'Absent',
  ON_LEAVE: 'On leave',
  HOLIDAY: 'Holiday',
  WEEKEND: 'Weekend',
};

export const ATTENDANCE_SOURCES = ['SELF', 'MACHINE', 'ADMIN', 'SYSTEM'] as const;
export type AttendanceSource = (typeof ATTENDANCE_SOURCES)[number];

export const ATTENDANCE_APPROVALS = ['PENDING', 'APPROVED', 'REJECTED', 'NOT_REQUIRED'] as const;
export type AttendanceApproval = (typeof ATTENDANCE_APPROVALS)[number];
export const ATTENDANCE_APPROVAL_LABELS: Record<AttendanceApproval, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  NOT_REQUIRED: 'Not required',
};

export const DAY_KINDS = ['WORKDAY', 'WEEKEND', 'HOLIDAY'] as const;
export type DayKind = (typeof DAY_KINDS)[number];

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Enter a month as YYYY-MM');
const instantSchema = z.iso.datetime({ offset: true, error: 'Enter a date and time' });
const reasonSchema = z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(300);

/**
 * GET /attendance. With `date`: the daily list, one row per visible active employee (a row with
 * `id: null` has no day yet). Without it: saved days in `from`..`to`, newest first, paged.
 */
export const attendanceListQuerySchema = z
  .object({
    date: bizDateSchema.optional(),
    from: bizDateSchema.optional(),
    to: bizDateSchema.optional(),
    employeeId: objectIdSchema.optional(),
    status: z.enum(ATTENDANCE_STATUSES).optional(),
    approval: z.enum(ATTENDANCE_APPROVALS).optional(),
    missingCheckOut: z.enum(['true']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { error: 'From is after To', path: ['to'] });
export type AttendanceListQuery = z.infer<typeof attendanceListQuerySchema>;

export const rejectAttendanceSchema = z.object({
  note: z.string().trim().min(3, 'Say why (at least 3 characters)').max(300),
});
export const approveBulkSchema = z.object({
  ids: z.array(objectIdSchema).min(1, 'Pick at least one day').max(200),
});
export type ApproveBulkInput = z.infer<typeof approveBulkSchema>;

/** Admin correction (FR-B4-04): any of times and status, always with a reason. `null` clears a time. */
export const correctAttendanceSchema = z
  .object({
    checkInAt: instantSchema.nullable().optional(),
    checkOutAt: instantSchema.nullable().optional(),
    status: z.enum(ATTENDANCE_STATUSES).optional(),
    reason: reasonSchema,
  })
  .refine(
    (v) => v.checkInAt !== undefined || v.checkOutAt !== undefined || v.status !== undefined,
    'Change a time or the status',
  );
export type CorrectAttendanceInput = z.infer<typeof correctAttendanceSchema>;

/** Admin enters a day that has no record yet (an employee without self check-in, or before close-day). */
export const createAttendanceSchema = z.object({
  employeeId: objectIdSchema,
  date: bizDateSchema,
  checkInAt: instantSchema.nullable().optional(),
  checkOutAt: instantSchema.nullable().optional(),
  status: z.enum(ATTENDANCE_STATUSES).optional(),
  reason: reasonSchema,
});
export type CreateAttendanceInput = z.infer<typeof createAttendanceSchema>;

export const attendanceReportQuerySchema = z.object({ month: monthSchema });
export const attendanceExportQuerySchema = z.object({
  month: monthSchema,
  format: z.enum(['xlsx', 'pdf']).default('xlsx'),
});
export type AttendanceReportQuery = z.infer<typeof attendanceReportQuerySchema>;

const employeeRef = z.object({ id: z.string(), code: z.string(), name: z.string(), designation: z.string() });

export const attendanceViewSchema = z.object({
  /** null: no day saved yet (daily list only). */
  id: z.string().nullable(),
  employee: employeeRef,
  date: z.string(),
  dayKind: z.enum(DAY_KINDS),
  status: z.enum(ATTENDANCE_STATUSES).nullable(),
  source: z.enum(ATTENDANCE_SOURCES).nullable(),
  approval: z.enum(ATTENDANCE_APPROVALS),
  approvalNote: z.string().nullable(),
  checkInAt: z.string().nullable(),
  checkOutAt: z.string().nullable(),
  lateMinutes: z.number().int(),
  workedMinutes: z.number().int().nullable(),
  missingCheckOut: z.boolean(),
  corrections: z.array(z.object({ by: z.string(), at: z.string(), reason: z.string() })),
});
export type AttendanceView = z.infer<typeof attendanceViewSchema>;

/** GET /attendance/me/today: what the /me card shows. `linked: false` → "ask Admin" (owner, 2026-12-17). */
export const todayViewSchema = z.object({
  linked: z.boolean(),
  date: z.string(),
  dayKind: z.enum(DAY_KINDS),
  holidayName: z.string().nullable(),
  selfCheckInAllowed: z.boolean(),
  day: attendanceViewSchema.nullable(),
  canCheckIn: z.boolean(),
  canCheckOut: z.boolean(),
});
export type TodayView = z.infer<typeof todayViewSchema>;

export const approveBulkResultSchema = z.object({ approved: z.number().int(), skipped: z.number().int() });

/** One month grid: a row per employee, a cell per day (null = no record and not a weekend or holiday). */
export const attendanceReportSchema = z.object({
  month: z.string(),
  days: z.array(z.object({ date: z.string(), dayKind: z.enum(DAY_KINDS) })),
  rows: z.array(
    z.object({
      employee: employeeRef,
      cells: z.array(z.enum(ATTENDANCE_STATUSES).nullable()),
      present: z.number().int(),
      late: z.number().int(),
      absent: z.number().int(),
      onLeave: z.number().int(),
      missingCheckOut: z.number().int(),
      pending: z.number().int(),
    }),
  ),
});
export type AttendanceReport = z.infer<typeof attendanceReportSchema>;

/** Short codes for the month grid (Excel and the client). */
export const STATUS_CODES: Record<AttendanceStatus, string> = {
  PRESENT: 'P',
  LATE: 'L',
  ABSENT: 'A',
  ON_LEAVE: 'LV',
  HOLIDAY: 'H',
  WEEKEND: 'W',
};
