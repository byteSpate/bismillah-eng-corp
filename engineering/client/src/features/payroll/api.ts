import { z } from 'zod';
import {
  runSummarySchema,
  runViewSchema,
  salaryStructureViewSchema,
  type MarkPaidInput,
  type RunSummary,
  type RunView,
  type SalaryStructureFormInput,
  type SalaryStructureView,
} from '@shared/schemas/payroll';
import { api } from '../../lib/http';

/** Payroll (Admin only, FR-B6-01). */
export const payrollApi = {
  structures: (): Promise<SalaryStructureView[]> =>
    api.get('/salary-structures', z.array(salaryStructureViewSchema)),
  /** Amounts go as typed ("30000.50"); the server converts them to paisa. */
  saveStructure: (employeeId: string, input: SalaryStructureFormInput): Promise<SalaryStructureView> =>
    api.send('PUT', `/salary-structures/${employeeId}`, salaryStructureViewSchema, input),
  runs: (): Promise<RunSummary[]> => api.get('/payroll-runs', z.array(runSummarySchema)),
  run: (id: string): Promise<RunView> => api.get(`/payroll-runs/${id}`, runViewSchema),
  open: (month: string): Promise<RunView> => api.send('POST', '/payroll-runs', runViewSchema, { month }),
  adjust: (id: string, employeeId: string, adjustment: string, adjustmentNote: string): Promise<RunView> =>
    api.send('PATCH', `/payroll-runs/${id}/lines/${employeeId}`, runViewSchema, {
      adjustment,
      adjustmentNote,
    }),
  regenerate: (id: string): Promise<RunView> =>
    api.send('POST', `/payroll-runs/${id}/regenerate`, runViewSchema),
  approve: (id: string): Promise<RunView> => api.send('POST', `/payroll-runs/${id}/approve`, runViewSchema),
  markPaid: (id: string, input: MarkPaidInput): Promise<RunView> =>
    api.send('POST', `/payroll-runs/${id}/mark-paid`, runViewSchema, input),
  paySheet: (id: string, month: string): Promise<void> =>
    api.download(`/payroll-runs/${id}/pay-sheet.pdf`, `pay-sheet-${month}.pdf`),
  payslips: (id: string, month: string): Promise<void> =>
    api.download(`/payroll-runs/${id}/payslips.pdf`, `payslips-${month}.pdf`),
  excel: (id: string, month: string): Promise<void> =>
    api.download(`/payroll-runs/${id}/export.xlsx`, `payroll-${month}.xlsx`),
};
