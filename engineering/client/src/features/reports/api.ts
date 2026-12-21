import {
  challanCostReportSchema,
  expensesReportSchema,
  partyDuesReportSchema,
  profitLossReportSchema,
  stockReportSchema,
  type ChallanCostReport,
  type EngReport,
  type ExpensesReport,
  type PartyDuesReport,
  type ProfitLossReport,
  type ReportRange,
  type StockReport,
} from '@shared/schemas/reports';
import { api } from '../../lib/http';

/** Engineering reports (trd.md §6.4 `GET /reports/:name`, `/reports/:name/export`). */
export const reportsApi = {
  receivables: (r: ReportRange): Promise<PartyDuesReport> =>
    api.get('/reports/receivables', partyDuesReportSchema, r),
  payables: (r: ReportRange): Promise<PartyDuesReport> =>
    api.get('/reports/payables', partyDuesReportSchema, r),
  expenses: (r: ReportRange): Promise<ExpensesReport> =>
    api.get('/reports/expenses', expensesReportSchema, r),
  challanCost: (r: ReportRange): Promise<ChallanCostReport> =>
    api.get('/reports/challan-cost', challanCostReportSchema, r),
  stock: (r: ReportRange): Promise<StockReport> => api.get('/reports/stock', stockReportSchema, r),
  profitLoss: (r: ReportRange): Promise<ProfitLossReport> =>
    api.get('/reports/profit-loss', profitLossReportSchema, r),
  export: (name: EngReport, r: ReportRange, format: 'xlsx' | 'pdf'): Promise<void> =>
    api.download(`/reports/${name}/export`, `${name}-${r.from}-to-${r.to}.${format}`, { ...r, format }),
};

export const reportKeys = {
  all: ['reports'] as const,
  one: (name: EngReport, r: ReportRange) => ['reports', name, r.from, r.to] as const,
};
