import {
  approveBulkResultSchema,
  attendanceReportSchema,
  attendanceViewSchema,
  todayViewSchema,
  type AttendanceApproval,
  type AttendanceReport,
  type AttendanceStatus,
  type AttendanceView,
  type CorrectAttendanceInput,
  type CreateAttendanceInput,
  type TodayView,
} from '@shared/schemas/attendance';
import { api, type ListMeta } from '../../lib/http';

export interface AttendanceListParams {
  date?: string;
  from?: string;
  to?: string;
  employeeId?: string;
  status?: AttendanceStatus;
  approval?: AttendanceApproval;
  missingCheckOut?: boolean;
  page?: number;
  limit?: number;
}

export const attendanceApi = {
  today: (): Promise<TodayView> => api.get('/attendance/me/today', todayViewSchema),
  checkIn: (): Promise<TodayView> => api.send('POST', '/attendance/check-in', todayViewSchema),
  checkOut: (): Promise<TodayView> => api.send('POST', '/attendance/check-out', todayViewSchema),
  list: (p: AttendanceListParams): Promise<{ rows: AttendanceView[]; meta: ListMeta }> =>
    api.list('/attendance', attendanceViewSchema, {
      date: p.date,
      from: p.from,
      to: p.to,
      employeeId: p.employeeId,
      status: p.status,
      approval: p.approval,
      missingCheckOut: p.missingCheckOut ? 'true' : undefined,
      page: p.page,
      limit: p.limit,
    }),
  approve: (id: string): Promise<AttendanceView> =>
    api.send('POST', `/attendance/${id}/approve`, attendanceViewSchema),
  reject: (id: string, note: string): Promise<AttendanceView> =>
    api.send('POST', `/attendance/${id}/reject`, attendanceViewSchema, { note }),
  approveBulk: (ids: string[]) =>
    api.send('POST', '/attendance/approve-bulk', approveBulkResultSchema, { ids }),
  correct: (id: string, input: CorrectAttendanceInput): Promise<AttendanceView> =>
    api.send('PATCH', `/attendance/${id}`, attendanceViewSchema, input),
  create: (input: CreateAttendanceInput): Promise<AttendanceView> =>
    api.send('POST', '/attendance', attendanceViewSchema, input),
  report: (month: string): Promise<AttendanceReport> =>
    api.get('/attendance/report', attendanceReportSchema, { month }),
  exportReport: (month: string, format: 'xlsx' | 'pdf'): Promise<void> =>
    api.download('/attendance/report/export', `attendance-${month}.${format}`, { month, format }),
};
