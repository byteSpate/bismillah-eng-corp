import { z } from 'zod';
import { emailSchema } from './common';

export const SETTING_KEYS = ['company', 'vat', 'attendance', 'payroll'] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export const settingKeyParamsSchema = z.object({ key: z.enum(SETTING_KEYS) });

export const companySettingSchema = z.object({
  name: z.string().trim().min(1, 'Enter the company name').max(120),
  address: z.string().trim().max(300).default(''),
  phone: z.string().trim().max(40).default(''),
  email: z.union([emailSchema, z.literal('')]).default(''),
  binNo: z.string().trim().max(40).default(''),
  logoFile: z.string().nullable().default(null),
});
export type CompanySetting = z.infer<typeof companySettingSchema>;

/** Rates are percent × 100 (15% = 1500). */
const rate = z.number().int().min(0).max(10_000);
export const vatSettingSchema = z
  .object({ defaultRate: rate, allowedRates: z.array(rate).min(1) })
  .refine((v) => v.allowedRates.includes(v.defaultRate), {
    path: ['defaultRate'],
    error: 'The default rate must be one of the allowed rates',
  });
export type VatSetting = z.infer<typeof vatSettingSchema>;

/** HH:MM, 24-hour, Asia/Dhaka. */
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Write the time as HH:MM, e.g. 09:00');
/** Day numbers as JavaScript counts them: 0 Sunday … 6 Saturday (5 = Friday). */
export const WEEK_DAYS = [0, 1, 2, 3, 4, 5, 6] as const;
export const WEEK_DAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** Attendance rules (FR-B4-03): late = check-in after office start + grace; weekend days; self check-in approval. */
export const attendanceSettingSchema = z
  .object({
    officeStart: clock,
    officeEnd: clock,
    graceMinutes: z.number().int().min(0, 'Grace can’t be negative').max(180, 'At most 180 minutes'),
    weekendDays: z
      .array(z.number().int().min(0).max(6))
      .max(6, 'Leave at least one working day')
      .refine((d) => new Set(d).size === d.length, 'A day is listed twice'),
    /** prd §10 Q1: every self check-in needs approval (current assumption). */
    requireSelfApproval: z.boolean(),
  })
  .refine((v) => v.officeEnd > v.officeStart, { path: ['officeEnd'], error: 'Office end must be after office start' });
export type AttendanceSetting = z.infer<typeof attendanceSettingSchema>;

/** Payroll (trd.md §5.3): whether absent and unpaid-leave days come off pay (owner 2026-12-21: on by default). */
export const ABSENCE_DEDUCTIONS = ['PER_DAY_OF_GROSS', 'NONE'] as const;
export const payrollSettingSchema = z.object({ absenceDeduction: z.enum(ABSENCE_DEDUCTIONS) });
export type PayrollSetting = z.infer<typeof payrollSettingSchema>;

export const SETTING_SCHEMAS = {
  company: companySettingSchema,
  vat: vatSettingSchema,
  attendance: attendanceSettingSchema,
  payroll: payrollSettingSchema,
} as const;
export interface SettingValues {
  company: CompanySetting;
  vat: VatSetting;
  attendance: AttendanceSetting;
  payroll: PayrollSetting;
}

export const SETTING_DEFAULTS: SettingValues = {
  company: { name: 'Bismillah Engineering Corporation', address: '', phone: '', email: '', binNo: '', logoFile: null },
  vat: { defaultRate: 1500, allowedRates: [0, 500, 750, 1000, 1500] },
  attendance: { officeStart: '09:00', officeEnd: '18:00', graceMinutes: 15, weekendDays: [5], requireSelfApproval: true },
  payroll: { absenceDeduction: 'PER_DAY_OF_GROSS' },
};
