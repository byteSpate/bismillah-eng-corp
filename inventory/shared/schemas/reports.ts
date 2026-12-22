import { z } from 'zod';
import { bizDateSchema } from '../dates';

/**
 * Inventory reports (prd.md FR-A8-03; trd.md §6.4, §5.3). Every report but the Daily one takes a date
 * range; all export to Excel and PDF. Money is a decimal string in taka, quantity a decimal string in
 * units. Only active documents dated in the range count; a voided one never does.
 */
export const INV_REPORTS = [
  'profit-loss',
  'sales',
  'sales-by-category',
  'purchases',
  'stock',
  'exchanges',
  'damages',
  'customer-dues',
  'supplier-dues',
  'expenses',
] as const;
export type InvReport = (typeof INV_REPORTS)[number];
export const INV_REPORT_LABELS: Record<InvReport | 'daily', string> = {
  'profit-loss': 'Profit and loss',
  sales: 'Sales',
  'sales-by-category': 'Sales by category',
  purchases: 'Purchases',
  stock: 'Stock',
  exchanges: 'Exchanges',
  damages: 'Damage',
  'customer-dues': 'Customer dues',
  'supplier-dues': 'Supplier dues',
  expenses: 'Expenses',
  daily: 'Daily',
};

const rangeShape = { from: bizDateSchema, to: bizDateSchema };
const rangeOrder = { path: ['to'], message: 'The end date is before the start date' };
const format = z.enum(['xlsx', 'pdf']).default('xlsx');

export const reportRangeSchema = z.object(rangeShape).refine((r) => r.from <= r.to, rangeOrder);
export type ReportRange = z.infer<typeof reportRangeSchema>;
export const reportParamsSchema = z.object({ name: z.enum(INV_REPORTS) });
export const reportExportQuerySchema = z
  .object({ ...rangeShape, format })
  .refine((r) => r.from <= r.to, rangeOrder);
export const dailyQuerySchema = z.object({ date: bizDateSchema });
export const dailyExportQuerySchema = z.object({ date: bizDateSchema, format });

const money = z.string();
const count = z.number().int().nonnegative();
const partyRef = { id: z.string(), code: z.string(), name: z.string() };
/** A sale's or exchange's customer: a party, or a walk-in (no id or code). */
const buyer = z.object({ id: z.string().nullable(), code: z.string().nullable(), name: z.string() });
const head = { from: z.string(), to: z.string() };

/** Active sales dated in the range. `net` is the total without VAT (after discounts, extra charges in). */
export const salesReportSchema = z.object({
  ...head,
  rows: z.array(
    z.object({
      id: z.string(),
      saleNo: z.string(),
      date: z.string(),
      customer: buyer,
      net: money,
      vat: money,
      total: money,
      paid: money,
    }),
  ),
  totals: z.object({ count, net: money, vat: money, total: money, paid: money }),
});
export type SalesReport = z.infer<typeof salesReportSchema>;

/**
 * Per product category (owner, 2026-12-22): sale lines (after line discounts, before the invoice
 * discount, without VAT) less what came back on exchanges in the range, plus exchange replacements.
 */
export const salesByCategoryReportSchema = z.object({
  ...head,
  rows: z.array(z.object({ id: z.string(), name: z.string(), qty: z.string(), amount: money })),
  total: money,
});
export type SalesByCategoryReport = z.infer<typeof salesByCategoryReportSchema>;

export const purchasesReportSchema = z.object({
  ...head,
  rows: z.array(
    z.object({
      id: z.string(),
      purchaseNo: z.string(),
      date: z.string(),
      supplier: z.object(partyRef),
      supplierInvoiceNo: z.string().nullable(),
      vat: money,
      total: money,
      paid: money,
    }),
  ),
  totals: z.object({ count, vat: money, total: money, paid: money }),
});
export type PurchasesReport = z.infer<typeof purchasesReportSchema>;

/**
 * Saleable stock per product: before `from`, in and out during the range, and at `to`, from the stock
 * history. Value is the closing quantity at today's average cost (past average costs aren't kept).
 */
export const stockReportSchema = z.object({
  ...head,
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
      value: money,
    }),
  ),
  totalValue: money,
});
export type StockReport = z.infer<typeof stockReportSchema>;

/** Active exchanges dated in the range. Difference = replacements − returns (> 0: the customer paid). */
export const exchangesReportSchema = z.object({
  ...head,
  rows: z.array(
    z.object({
      id: z.string(),
      exchangeNo: z.string(),
      date: z.string(),
      saleNo: z.string(),
      customer: buyer,
      returned: money,
      issued: money,
      difference: money,
      settlement: z.string(),
    }),
  ),
  totals: z.object({ count, returned: money, issued: money, difference: money }),
});
export type ExchangesReport = z.infer<typeof exchangesReportSchema>;

/** Damage records dated in the range, at the cost kept on each, with where each one stands now. */
export const damagesReportSchema = z.object({
  ...head,
  rows: z.array(
    z.object({
      id: z.string(),
      damageNo: z.string(),
      date: z.string(),
      product: z.object({ ...partyRef, unit: z.string() }),
      type: z.string(),
      source: z.string(),
      qty: z.string(),
      value: money,
      state: z.string(),
    }),
  ),
  totals: z.object({ count, value: money }),
});
export type DamagesReport = z.infer<typeof damagesReportSchema>;

/**
 * Customer and supplier dues (as Engineering, period movement): per party, the balance before
 * `from`, what was charged in the range (everything but payments), what was paid (payments, net of
 * their voids), and the balance at `to`. Closing = opening + charged − paid.
 */
export const partyDuesReportSchema = z.object({
  ...head,
  rows: z.array(z.object({ ...partyRef, opening: money, charged: money, paid: money, closing: money })),
  totals: z.object({ opening: money, charged: money, paid: money, closing: money }),
});
export type PartyDuesReport = z.infer<typeof partyDuesReportSchema>;

export const expensesReportSchema = z.object({
  ...head,
  byCategory: z.array(z.object({ id: z.string(), name: z.string(), count, amount: money })),
  rows: z.array(
    z.object({
      id: z.string(),
      expenseNo: z.string(),
      date: z.string(),
      category: z.string(),
      method: z.string(),
      note: z.string().nullable(),
      amount: money,
    }),
  ),
  total: money,
});
export type ExpensesReport = z.infer<typeof expensesReportSchema>;

/**
 * Profit and loss (owner, 2026-12-22), active documents dated in the range, without VAT:
 * - net sales = sales + exchange replacements − exchange returns (their VAT share taken off);
 * - cost of goods = cost of goods sold and issued on exchanges − cost of goods returned;
 * - gross profit = net sales − cost of goods; less damage written off in the range; less expenses.
 */
export const profitLossReportSchema = z.object({
  ...head,
  sales: z.object({ count, amount: money }),
  replacements: z.object({ count, amount: money }),
  returns: z.object({ count, amount: money }),
  netSales: money,
  costOfGoods: z.object({ sold: money, issued: money, returned: money, amount: money }),
  grossProfit: money,
  damageWrittenOff: money,
  expenses: z.array(z.object({ id: z.string(), name: z.string(), amount: money })),
  expensesTotal: money,
  netProfit: money,
});
export type ProfitLossReport = z.infer<typeof profitLossReportSchema>;

/**
 * The counter day (owner, 2026-12-22), the same for every role: that day's sales, money received by
 * method (sales, later payments, exchange top-ups), exchanges and cash refunds paid. No costs.
 */
export const dailyReportSchema = z.object({
  date: z.string(),
  sales: z.object({
    rows: z.array(
      z.object({
        id: z.string(),
        saleNo: z.string(),
        customer: buyer,
        vat: money,
        total: money,
        paid: money,
      }),
    ),
    count,
    vat: money,
    total: money,
  }),
  received: z.object({
    byMethod: z.array(z.object({ method: z.string(), count, amount: money })),
    total: money,
  }),
  exchanges: z.object({ count, difference: money }),
  refunds: z.object({ count, amount: money }),
});
export type DailyReport = z.infer<typeof dailyReportSchema>;
