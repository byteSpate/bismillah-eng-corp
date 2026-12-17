import type { WorkUnit } from '@shared/enums';
import { employeeViewSchema, type EmployeeFormInput, type EmployeeView } from '@shared/schemas/employees';
import { api, type ListMeta } from '../../lib/http';

export interface EmployeeListParams {
  page: number;
  limit: number;
  q: string;
  workUnit: WorkUnit | undefined;
  active: 'true' | 'false' | undefined;
}
export type EmployeePatch = Partial<EmployeeFormInput> & { isActive?: boolean };

export const employeesApi = {
  get: (id: string): Promise<EmployeeView> => api.get(`/employees/${id}`, employeeViewSchema),
  list: (p: EmployeeListParams): Promise<{ rows: EmployeeView[]; meta: ListMeta }> =>
    api.list('/employees', employeeViewSchema, { page: p.page, limit: p.limit, q: p.q, workUnit: p.workUnit, active: p.active }),
  create: (input: EmployeeFormInput): Promise<EmployeeView> => api.send('POST', '/employees', employeeViewSchema, input),
  update: (id: string, input: EmployeePatch): Promise<EmployeeView> => api.send('PATCH', `/employees/${id}`, employeeViewSchema, input),
};
