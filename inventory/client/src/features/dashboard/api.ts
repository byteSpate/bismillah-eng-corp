import { dashboardViewSchema, type DashboardView } from '@shared/schemas/dashboard';
import { api } from '../../lib/http';

/** The Inventory dashboard (trd.md §6.4 `GET /dashboard`): Admin and Manager see it all. */
export const dashboardApi = {
  summary: (): Promise<DashboardView> => api.get('/dashboard', dashboardViewSchema),
};

export const dashboardKeys = { all: ['dashboard'] as const };
