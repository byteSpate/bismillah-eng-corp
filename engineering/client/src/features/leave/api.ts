import { z } from 'zod';
import {
  leaveBalanceViewSchema,
  leavePreviewSchema,
  leaveRequestViewSchema,
  leaveTypeViewSchema,
  type LeaveBalanceView,
  type LeavePreview,
  type LeaveRequestInput,
  type LeaveRequestView,
  type LeaveStatus,
  type LeaveTypeView,
  type Session,
  type UpdateLeaveTypeInput,
} from '@shared/schemas/leave';
import { api, type ListMeta } from '../../lib/http';

export interface LeaveListParams {
  status?: LeaveStatus;
  mine?: boolean;
  page?: number;
  limit?: number;
}
export interface PreviewParams {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  startSession: Session;
  endSession: Session;
}

export const leaveApi = {
  types: (): Promise<LeaveTypeView[]> => api.get('/leave-types', z.array(leaveTypeViewSchema)),
  updateType: (id: string, input: UpdateLeaveTypeInput): Promise<LeaveTypeView> =>
    api.send('PUT', `/leave-types/${id}`, leaveTypeViewSchema, input),
  myBalances: (): Promise<LeaveBalanceView[]> =>
    api.get('/leave-balances/me', z.array(leaveBalanceViewSchema)),
  preview: (p: PreviewParams): Promise<LeavePreview> =>
    api.get('/leave-requests/preview', leavePreviewSchema, { ...p }),
  list: (p: LeaveListParams): Promise<{ rows: LeaveRequestView[]; meta: ListMeta }> =>
    api.list('/leave-requests', leaveRequestViewSchema, {
      status: p.status,
      mine: p.mine ? 'true' : undefined,
      page: p.page,
      limit: p.limit,
    }),
  apply: (input: LeaveRequestInput): Promise<LeaveRequestView> =>
    api.send('POST', '/leave-requests', leaveRequestViewSchema, input),
  approve: (id: string): Promise<LeaveRequestView> =>
    api.send('POST', `/leave-requests/${id}/approve`, leaveRequestViewSchema),
  reject: (id: string, note: string): Promise<LeaveRequestView> =>
    api.send('POST', `/leave-requests/${id}/reject`, leaveRequestViewSchema, { note }),
  cancel: (id: string): Promise<LeaveRequestView> =>
    api.send('POST', `/leave-requests/${id}/cancel`, leaveRequestViewSchema),
  calendar: (month: string): Promise<LeaveRequestView[]> =>
    api.get('/leave-calendar', z.array(leaveRequestViewSchema), { month }),
};
