/**
 * Employees (schema.md §10, trd.md §6.4 HR `/employees`): every staff member, showroom included.
 * Built in M4 so assets can be assigned (owner's choice 2026-12-17); M5 adds team reads, user links,
 * attendance and leave. Admin only for now.
 */
import { z } from 'zod';
import { bizDateSchema } from '../dates';
import { EMPLOYMENT_TYPES, GENDERS, WORK_UNITS } from '../enums';
import { emailSchema, listQuerySchema, objectIdSchema, phoneSchema } from './common';

const blankToNull = <T>(v: T | '' | null | undefined): T | null | undefined => (v === '' ? null : v);
const optionalText = (max: number) => z.string().trim().max(max).nullish().transform(blankToNull);

const fields = {
  name: z.string().trim().min(1, 'Enter a name').max(120),
  phone: phoneSchema,
  email: z.union([z.literal(''), emailSchema]).nullish().transform(blankToNull),
  designation: z.string().trim().min(1, 'Enter a designation').max(80),
  workUnit: z.enum(WORK_UNITS),
  managerId: z.union([z.literal(''), objectIdSchema]).nullish().transform(blankToNull),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  gender: z.enum(GENDERS),
  joinDate: bizDateSchema,
  exitDate: z.union([z.literal(''), bizDateSchema]).nullish().transform(blankToNull),
  /** Permission-based self check-in (FR-B4-01). */
  selfCheckInAllowed: z.boolean().optional(),
  /** The attendance machine's PIN (later). */
  deviceUserId: optionalText(20),
};

const exitAfterJoin = (v: { joinDate?: string; exitDate?: string | null }) => !v.joinDate || !v.exitDate || v.exitDate >= v.joinDate;

export const employeeInputSchema = z.object(fields).refine(exitAfterJoin, { error: 'The exit date is before the join date', path: ['exitDate'] });
export type EmployeeInput = z.infer<typeof employeeInputSchema>;
export type EmployeeFormInput = z.input<typeof employeeInputSchema>;

export const updateEmployeeSchema = z
  .object(fields)
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update')
  .refine(exitAfterJoin, { error: 'The exit date is before the join date', path: ['exitDate'] });
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;

export const employeeListQuerySchema = listQuerySchema.extend({
  workUnit: z.enum(WORK_UNITS).optional(),
  active: z.enum(['true', 'false']).optional(),
});
export type EmployeeListQuery = z.infer<typeof employeeListQuerySchema>;

const ref = z.object({ id: z.string(), code: z.string(), name: z.string() });

export const employeeViewSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  designation: z.string(),
  workUnit: z.enum(WORK_UNITS),
  manager: ref.nullable(),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  gender: z.enum(GENDERS),
  joinDate: z.string(),
  exitDate: z.string().nullable(),
  isActive: z.boolean(),
  selfCheckInAllowed: z.boolean(),
  deviceUserId: z.string().nullable(),
  /** Assets they hold now (FR-B3-04; deactivating warns about these, app-flow.md §5.3). */
  assets: z.array(z.object({ id: z.string(), tagNo: z.string(), name: z.string() })),
  createdAt: z.string(),
});
export type EmployeeView = z.infer<typeof employeeViewSchema>;
