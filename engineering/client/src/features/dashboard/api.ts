import { dashboardViewSchema, type DashboardView } from '@shared/schemas/dashboard';
import type { EngReport, ReportRange } from '@shared/schemas/reports';
import { api } from '../../lib/http';

/** The Engineering Admin dashboard (trd.md §6.4 `GET /dashboard`). */
export const dashboardApi = {
  summary: (): Promise<DashboardView> => api.get('/dashboard', dashboardViewSchema),
};

export const dashboardKeys = {
  all: ['dashboard'] as const,
  /** Its own copy of a report: the Reports page must load afresh, not show what the dashboard loaded earlier. */
  report: (name: EngReport, r: ReportRange) => ['dashboard', name, r.from, r.to] as const,
};
