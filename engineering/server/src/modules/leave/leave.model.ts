import mongoose from 'mongoose';
import { GENDERS, type Gender } from '@shared/enums';
import {
  ACCRUAL_BASES,
  LEAVE_CODES,
  LEAVE_STATUSES,
  SESSIONS,
  type AccrualBasis,
  type LeaveCode,
  type LeaveStatus,
  type Session,
} from '@shared/schemas/leave';

/** schema.md §10 leaveTypes: seeded per the Bangladesh Labour Act (owner, 2026-12-19); Admin edits all but the code. */
export interface LeaveTypeDoc {
  code: LeaveCode;
  name: string;
  isPaid: boolean;
  annualQuota: number;
  carryForwardPct: number;
  maxConsecutive: number | null;
  allowsBackdating: boolean;
  allowsHalfDay: boolean;
  countsHolidays: boolean;
  accrualBasis: AccrualBasis;
  minServiceMonths: number;
  maxAccrual: number | null;
  genderRestriction: Gender | null;
  isActive: boolean;
}

const leaveTypeSchema = new mongoose.Schema<LeaveTypeDoc>(
  {
    code: { type: String, enum: LEAVE_CODES, required: true },
    name: { type: String, required: true, trim: true },
    isPaid: { type: Boolean, default: true },
    annualQuota: { type: Number, required: true },
    carryForwardPct: { type: Number, default: 0 },
    maxConsecutive: { type: Number, default: null },
    allowsBackdating: { type: Boolean, default: false },
    allowsHalfDay: { type: Boolean, default: true },
    countsHolidays: { type: Boolean, default: false },
    accrualBasis: { type: String, enum: ACCRUAL_BASES, default: 'PRO_RATED' },
    minServiceMonths: { type: Number, default: 0 },
    maxAccrual: { type: Number, default: null },
    genderRestriction: { type: String, enum: [...GENDERS, null], default: null },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
);
leaveTypeSchema.index({ code: 1 }, { unique: true });
leaveTypeSchema.index({ name: 1 }, { unique: true });

export const LeaveType = mongoose.model<LeaveTypeDoc>('LeaveType', leaveTypeSchema, 'leaveTypes');

/** schema.md §10 leaveBalances: `used` and `carriedIn` are stored; `accrued` is the last computed value. Days, step 0.5. */
export interface LeaveBalanceDoc {
  employee: mongoose.Types.ObjectId;
  leaveType: mongoose.Types.ObjectId;
  year: number;
  accrued: number;
  carriedIn: number;
  used: number;
}

const leaveBalanceSchema = new mongoose.Schema<LeaveBalanceDoc>(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    leaveType: { type: mongoose.Schema.Types.ObjectId, ref: 'LeaveType', required: true },
    year: { type: Number, required: true },
    accrued: { type: Number, default: 0 },
    carriedIn: { type: Number, default: 0 },
    used: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false },
);
leaveBalanceSchema.index({ employee: 1, leaveType: 1, year: 1 }, { unique: true });

export const LeaveBalance = mongoose.model<LeaveBalanceDoc>(
  'LeaveBalance',
  leaveBalanceSchema,
  'leaveBalances',
);

/** schema.md §10 leaveRequests. */
export interface LeaveRequestDoc {
  employee: mongoose.Types.ObjectId;
  leaveType: mongoose.Types.ObjectId;
  startDate: string;
  endDate: string;
  startSession: Session;
  endSession: Session;
  chargedDays: number;
  reason: string | null;
  status: LeaveStatus;
  decidedBy: mongoose.Types.ObjectId | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const leaveRequestSchema = new mongoose.Schema<LeaveRequestDoc>(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    leaveType: { type: mongoose.Schema.Types.ObjectId, ref: 'LeaveType', required: true },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    startSession: { type: String, enum: SESSIONS, default: 'FIRST_HALF' },
    endSession: { type: String, enum: SESSIONS, default: 'SECOND_HALF' },
    chargedDays: { type: Number, required: true },
    reason: { type: String, default: null },
    status: { type: String, enum: LEAVE_STATUSES, default: 'PENDING' },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
leaveRequestSchema.index({ employee: 1, startDate: 1 });
leaveRequestSchema.index({ status: 1, startDate: 1 });

export const LeaveRequest = mongoose.model<LeaveRequestDoc>(
  'LeaveRequest',
  leaveRequestSchema,
  'leaveRequests',
);

/**
 * The Labour Act defaults (owner, 2026-12-19, until the client sends their policy). Inserted once by
 * code; Admin's later edits are never overwritten.
 */
export const DEFAULT_LEAVE_TYPES: readonly LeaveTypeDoc[] = [
  {
    code: 'CASUAL',
    name: 'Casual',
    isPaid: true,
    annualQuota: 10,
    carryForwardPct: 0,
    maxConsecutive: null,
    allowsBackdating: false,
    allowsHalfDay: true,
    countsHolidays: false,
    accrualBasis: 'PRO_RATED',
    minServiceMonths: 0,
    maxAccrual: null,
    genderRestriction: null,
    isActive: true,
  },
  {
    code: 'SICK',
    name: 'Sick',
    isPaid: true,
    annualQuota: 14,
    carryForwardPct: 0,
    maxConsecutive: null,
    allowsBackdating: true,
    allowsHalfDay: true,
    countsHolidays: false,
    accrualBasis: 'PRO_RATED',
    minServiceMonths: 0,
    maxAccrual: null,
    genderRestriction: null,
    isActive: true,
  },
  {
    code: 'EARNED',
    name: 'Earned (annual)',
    isPaid: true,
    annualQuota: 0,
    carryForwardPct: 100,
    maxConsecutive: null,
    allowsBackdating: false,
    allowsHalfDay: false,
    countsHolidays: true,
    accrualBasis: 'EARNED_BY_DAYS_WORKED',
    minServiceMonths: 12,
    maxAccrual: 60,
    genderRestriction: null,
    isActive: true,
  },
  {
    code: 'MATERNITY',
    name: 'Maternity',
    isPaid: true,
    annualQuota: 112,
    carryForwardPct: 0,
    maxConsecutive: 112,
    allowsBackdating: false,
    allowsHalfDay: false,
    countsHolidays: true,
    accrualBasis: 'UPFRONT',
    minServiceMonths: 6,
    maxAccrual: null,
    genderRestriction: 'FEMALE',
    isActive: true,
  },
  {
    code: 'UNPAID',
    name: 'Unpaid',
    isPaid: false,
    annualQuota: 0,
    carryForwardPct: 0,
    maxConsecutive: null,
    allowsBackdating: false,
    allowsHalfDay: true,
    countsHolidays: false,
    accrualBasis: 'UPFRONT',
    minServiceMonths: 0,
    maxAccrual: null,
    genderRestriction: null,
    isActive: true,
  },
];

export async function ensureLeaveTypes(): Promise<void> {
  await LeaveType.bulkWrite(
    DEFAULT_LEAVE_TYPES.map((t) => ({
      updateOne: { filter: { code: t.code }, update: { $setOnInsert: t }, upsert: true },
    })),
  );
}
