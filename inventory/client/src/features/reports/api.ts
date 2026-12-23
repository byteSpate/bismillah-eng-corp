import {
  dailyReportSchema,
  damagesReportSchema,
  exchangesReportSchema,
  expensesReportSchema,
  partyDuesReportSchema,
  profitLossReportSchema,
  purchasesReportSchema,
  salesByCategoryReportSchema,
  salesReportSchema,
  stockReportSchema,
  type DailyReport,
  type DamagesReport,
  type ExchangesReport,
  type ExpensesReport,
  type InvReport,
  type PartyDuesReport,
  type ProfitLossReport,
  type PurchasesReport,
  type ReportRange,
  type SalesByCategoryReport,
  type SalesReport,
  type StockReport,
} from '@shared/schemas/reports';
import { api } from '../../lib/http';

/** Inventory reports (trd.md §6.4 `GET /reports/:name`, `/reports/daily`, and their `/export`). */
export const reportsApi = {
  profitLoss: (r: ReportRange): Promise<ProfitLossReport> =>
    api.get('/reports/profit-loss', profitLossReportSchema, r),
  sales: (r: ReportRange): Promise<SalesReport> => api.get('/reports/sales', salesReportSchema, r),
  salesByCategory: (r: ReportRange): Promise<SalesByCategoryReport> =>
    api.get('/reports/sales-by-category', salesByCategoryReportSchema, r),
  purchases: (r: ReportRange): Promise<PurchasesReport> =>
    api.get('/reports/purchases', purchasesReportSchema, r),
  stock: (r: ReportRange): Promise<StockReport> => api.get('/reports/stock', stockReportSchema, r),
  exchanges: (r: ReportRange): Promise<ExchangesReport> =>
    api.get('/reports/exchanges', exchangesReportSchema, r),
  damages: (r: ReportRange): Promise<DamagesReport> => api.get('/reports/damages', damagesReportSchema, r),
  customerDues: (r: ReportRange): Promise<PartyDuesReport> =>
    api.get('/reports/customer-dues', partyDuesReportSchema, r),
  supplierDues: (r: ReportRange): Promise<PartyDuesReport> =>
    api.get('/reports/supplier-dues', partyDuesReportSchema, r),
  expenses: (r: ReportRange): Promise<ExpensesReport> =>
    api.get('/reports/expenses', expensesReportSchema, r),
  daily: (date: string): Promise<DailyReport> => api.get('/reports/daily', dailyReportSchema, { date }),
  export: (name: InvReport, r: ReportRange, format: 'xlsx' | 'pdf'): Promise<void> =>
    api.download(`/reports/${name}/export`, `${name}-${r.from}-to-${r.to}.${format}`, { ...r, format }),
  exportDaily: (date: string, format: 'xlsx' | 'pdf'): Promise<void> =>
    api.download('/reports/daily/export', `daily-${date}.${format}`, { date, format }),
};

export const reportKeys = {
  all: ['reports'] as const,
  one: (name: InvReport, r: ReportRange) => ['reports', name, r.from, r.to] as const,
  daily: (date: string) => ['reports', 'daily', date] as const,
};
