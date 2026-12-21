import { z } from 'zod';
import { bizDateSchema } from '../dates';

/**
 * Engineering reports (prd.md FR-B7-03, FR-B8-05; trd.md §6.4). Every report takes a date range and
 * exports to Excel and PDF. Money is a decimal string in taka, quantity a decimal string in units.
 */
export const ENG_REPORTS = [
  'receivables',
  'payables',
  'expenses',
  'profit-loss',
  'challan-cost',
  'stock',
] as const;
export type EngReport = (typeof ENG_REPORTS)[number];
export const ENG_REPORT_LABELS: Record<EngReport, string> = {
  receivables: 'Receivables',
  payables: 'Payables',
  expenses: 'Expenses',
  'profit-loss': 'Profit and loss',
  'challan-cost': 'Cost of challan goods',
  stock: 'Stock',
};

const rangeShape = { from: bizDateSchema, to: bizDateSchema };
const rangeOrder = { path: ['to'], message: 'The end date is before the start date' };

export const reportRangeSchema = z.object(rangeShape).refine((r) => r.from <= r.to, rangeOrder);
export type ReportRange = z.infer<typeof reportRangeSchema>;

export const reportParamsSchema = z.object({ name: z.enum(ENG_REPORTS) });
export const reportExportQuerySchema = z
  .object({ ...rangeShape, format: z.enum(['xlsx', 'pdf']).default('xlsx') })
  .refine((r) => r.from <= r.to, rangeOrder);

const partyRef = { id: z.string(), code: z.string(), name: z.string() };

/**
 * Receivables (customers) and payables (suppliers): per party, the balance before `from`, what was
 * charged in the range (invoices or bills, net of voids, plus any opening entry dated in it), what
 * was paid in it (payments, net of voids), and the balance at `to`. Closing = opening + charged − paid.
 */
export const partyDuesRowSchema = z.object({
  ...partyRef,
  opening: z.string(),
  charged: z.string(),
  paid: z.string(),
  closing: z.string(),
});
export const partyDuesReportSchema = z.object({
  from: z.string(),
  to: z.string(),
  rows: z.array(partyDuesRowSchema),
  totals: z.object({ opening: z.string(), charged: z.string(), paid: z.string(), closing: z.string() }),
});
export type PartyDuesReport = z.infer<typeof partyDuesReportSchema>;

export const expensesReportSchema = z.object({
  from: z.string(),
  to: z.string(),
  byCategory: z.array(
    z.object({ id: z.string(), name: z.string(), count: z.number().int(), amount: z.string() }),
  ),
  rows: z.array(
    z.object({
      id: z.string(),
      expenseNo: z.string(),
      date: z.string(),
      category: z.string(),
      method: z.string(),
      note: z.string().nullable(),
      amount: z.string(),
    }),
  ),
  total: z.string(),
});
export type ExpensesReport = z.infer<typeof expensesReportSchema>;

/** Active challans dated in the range, at the stock cost kept on each line when it was saved. */
export const challanCostReportSchema = z.object({
  from: z.string(),
  to: z.string(),
  rows: z.array(
    z.object({
      id: z.string(),
      challanNo: z.string(),
      date: z.string(),
      customer: z.object(partyRef),
      order: z.object({ id: z.string(), orderNo: z.string() }),
      invoiceNo: z.string().nullable(),
      cost: z.string(),
    }),
  ),
  total: z.string(),
});
export type ChallanCostReport = z.infer<typeof challanCostReportSchema>;

/**
 * Per product: stock before `from`, in and out during the range, and stock at `to`, from the stock
 * history. Value is the closing quantity at today's average cost (past average costs aren't kept).
 */
export const stockReportSchema = z.object({
  from: z.string(),
  to: z.string(),
  rows: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      unit: z.string(),
      opening: z.string(),
      in: z.string(),
      out: z.string(),
      closing: z.string(),
      avgCost: z.string(),
      value: z.string(),
    }),
  ),
  totalValue: z.string(),
});
export type StockReport = z.infer<typeof stockReportSchema>;

/**
 * Profit and loss (owner, 2026-12-21): invoices without VAT − stock cost of challan goods − bill
 * lines that didn't go into stock − expenses (salary included). Amounts may be negative.
 */
export const profitLossReportSchema = z.object({
  from: z.string(),
  to: z.string(),
  revenue: z.object({ invoices: z.number().int(), amount: z.string() }),
  challanCost: z.object({ challans: z.number().int(), amount: z.string() }),
  billCost: z.object({ lines: z.number().int(), amount: z.string() }),
  grossProfit: z.string(),
  expenses: z.array(z.object({ id: z.string(), name: z.string(), amount: z.string() })),
  expensesTotal: z.string(),
  netProfit: z.string(),
});
export type ProfitLossReport = z.infer<typeof profitLossReportSchema>;
