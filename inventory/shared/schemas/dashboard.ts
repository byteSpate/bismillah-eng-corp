import { z } from 'zod';

/**
 * The Inventory dashboard (FR-A8-02, trd.md §6.4 `GET /dashboard`). Money is a decimal string and
 * quantity a decimal string of whole or milli units, like every other view.
 * - `today`: today's sales and purchases, for everyone with `reports.daily`.
 * - `full`: the rest, for Admin and Manager (`reports.all`); `null` for Showroom staff, whose daily
 *   view is the Daily report (owner, 2026-12-22).
 */
const count = z.number().int().nonnegative();
const money = z.string();
const party = z.object({ id: z.string(), code: z.string(), name: z.string(), balance: money });

export const DASHBOARD_TOP = 5;

export const dashboardViewSchema = z.object({
  date: z.string(),
  today: z.object({
    sales: z.object({ count, total: money }),
    purchases: z.object({ count, total: money }),
  }),
  full: z
    .object({
      openingLocked: z.boolean(),
      customerDues: z.object({ total: money, customers: count, top: z.array(party) }),
      supplierDues: z.object({ total: money, suppliers: count, top: z.array(party) }),
      lowStock: z.object({
        count,
        items: z.array(
          z.object({
            id: z.string(),
            code: z.string(),
            name: z.string(),
            unit: z.string(),
            stockQty: z.string(),
            minStock: z.string(),
          }),
        ),
      }),
      /** This month (the 1st to today) by net sales amount: line totals less what was returned. */
      topProducts: z.object({
        from: z.string(),
        items: z.array(
          z.object({
            id: z.string(),
            code: z.string(),
            name: z.string(),
            unit: z.string(),
            qty: z.string(),
            amount: money,
          }),
        ),
      }),
    })
    .nullable(),
});
export type DashboardView = z.infer<typeof dashboardViewSchema>;
