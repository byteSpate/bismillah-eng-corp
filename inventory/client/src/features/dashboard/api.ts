import { dashboardViewSchema, type DashboardView } from '@shared/schemas/dashboard';
import type { InvReport, ReportRange } from '@shared/schemas/reports';
import { api } from '../../lib/http';

/** The Inventory dashboard (trd.md §6.4 `GET /dashboard`): Admin and Manager see it all. */
export const dashboardApi = {
  summary: (): Promise<DashboardView> => api.get('/dashboard', dashboardViewSchema),
};

export const dashboardKeys = {
  all: ['dashboard'] as const,
  /** Its own copy of a report: the Reports page must load afresh, not show what the dashboard loaded earlier. */
  report: (name: InvReport, r: ReportRange) => ['dashboard', name, r.from, r.to] as const,
};
