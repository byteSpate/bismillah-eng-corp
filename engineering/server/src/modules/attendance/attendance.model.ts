import mongoose from 'mongoose';
import {
  ATTENDANCE_APPROVALS,
  ATTENDANCE_SOURCES,
  ATTENDANCE_STATUSES,
  type AttendanceApproval,
  type AttendanceSource,
  type AttendanceStatus,
} from '@shared/schemas/attendance';

/** schema.md §10 attendance: one doc per employee per day. */
export interface AttendanceCorrection {
  by: mongoose.Types.ObjectId;
  at: Date;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  reason: string;
}
export interface AttendanceDoc {
  employee: mongoose.Types.ObjectId;
  date: string;
  checkInAt: Date | null;
  checkOutAt: Date | null;
  status: AttendanceStatus;
  source: AttendanceSource;
  approval: AttendanceApproval;
  approvedBy: mongoose.Types.ObjectId | null;
  approvedAt: Date | null;
  approvalNote: string | null;
  lateMinutes: number;
  workedMinutes: number | null;
  missingCheckOut: boolean;
  leaveRequest: mongoose.Types.ObjectId | null;
  checkInIp: string | null;
  checkOutIp: string | null;
  corrections: AttendanceCorrection[];
  createdAt: Date;
  updatedAt: Date;
}

const correctionSchema = new mongoose.Schema<AttendanceCorrection>(
  {
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, required: true },
    before: { type: mongoose.Schema.Types.Mixed, required: true },
    after: { type: mongoose.Schema.Types.Mixed, required: true },
    reason: { type: String, required: true },
  },
  { _id: false },
);

const attendanceSchema = new mongoose.Schema<AttendanceDoc>(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    date: { type: String, required: true },
    checkInAt: { type: Date, default: null },
    checkOutAt: { type: Date, default: null },
    status: { type: String, enum: ATTENDANCE_STATUSES, required: true },
    source: { type: String, enum: ATTENDANCE_SOURCES, required: true },
    approval: { type: String, enum: ATTENDANCE_APPROVALS, default: 'NOT_REQUIRED' },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    approvalNote: { type: String, default: null },
    lateMinutes: { type: Number, default: 0 },
    workedMinutes: { type: Number, default: null },
    missingCheckOut: { type: Boolean, default: false },
    leaveRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'LeaveRequest', default: null },
    checkInIp: { type: String, default: null },
    checkOutIp: { type: String, default: null },
    corrections: { type: [correctionSchema], default: [] },
  },
  { timestamps: true, versionKey: false },
);
attendanceSchema.index({ employee: 1, date: 1 }, { unique: true });
attendanceSchema.index({ date: 1, status: 1 });
attendanceSchema.index({ approval: 1, date: 1 });

export const Attendance = mongoose.model<AttendanceDoc>('Attendance', attendanceSchema, 'attendance');

/** schema.md §10 attendancePunches: raw punches (self now, the machine later, trd.md §5.8). */
export interface AttendancePunchDoc {
  employee: mongoose.Types.ObjectId;
  at: Date;
  kind: 'IN' | 'OUT' | 'UNKNOWN';
  source: AttendanceSource;
  device: mongoose.Types.ObjectId | null;
  ip: string | null;
  raw: unknown;
}

const punchSchema = new mongoose.Schema<AttendancePunchDoc>(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    at: { type: Date, required: true },
    kind: { type: String, enum: ['IN', 'OUT', 'UNKNOWN'], required: true },
    source: { type: String, enum: ATTENDANCE_SOURCES, required: true },
    device: { type: mongoose.Schema.Types.ObjectId, default: null },
    ip: { type: String, default: null },
    raw: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { versionKey: false },
);
punchSchema.index({ employee: 1, at: 1, source: 1 }, { unique: true });
punchSchema.index({ at: 1 });

export const AttendancePunch = mongoose.model<AttendancePunchDoc>('AttendancePunch', punchSchema, 'attendancePunches');
