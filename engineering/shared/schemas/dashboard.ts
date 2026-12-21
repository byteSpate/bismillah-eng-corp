import { z } from 'zod';
import { DAY_KINDS } from './attendance';

/**
 * The Engineering Admin dashboard (app-flow.md §1.1, owner 2026-12-21): jobs, receivables, payables
 * and today's attendance. Money is a decimal string, like every other view.
 */
const count = z.number().int().nonnegative();
const money = z.string();

export const OPEN_JOB_STATES = ['RECEIVED', 'PARTLY_DELIVERED', 'DELIVERED', 'INVOICED'] as const;

export const dashboardViewSchema = z.object({
  date: z.string(),
  openingLocked: z.boolean(),
  jobs: z.object({
    open: count,
    byState: z.object({ RECEIVED: count, PARTLY_DELIVERED: count, DELIVERED: count, INVOICED: count }),
    uninvoicedChallans: z.object({ count, value: money }),
  }),
  receivables: z.object({
    total: money,
    customers: count,
    overdue: z.object({ count, amount: money }),
    top: z.array(z.object({ id: z.string(), code: z.string(), name: z.string(), balance: money })),
  }),
  payables: z.object({ total: money, suppliers: count }),
  attendance: z.object({
    dayKind: z.enum(DAY_KINDS),
    holidayName: z.string().nullable(),
    employees: count,
    present: count,
    late: count,
    absent: count,
    onLeave: count,
    notCheckedIn: count,
    pendingCheckIns: count,
    pendingLeave: count,
  }),
});
export type DashboardView = z.infer<typeof dashboardViewSchema>;
