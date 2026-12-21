import mongoose from 'mongoose';
import {
  COMPONENT_KINDS,
  RUN_STATES,
  SALARY_METHODS,
  type ComponentKind,
  type RunState,
  type SalaryMethod,
} from '@shared/schemas/payroll';

/** schema.md §11. Admin only. Money is integer paisa. */
export interface ComponentDoc {
  kind: ComponentKind;
  name: string;
  amount: number;
}
const componentSchema = new mongoose.Schema<ComponentDoc>(
  {
    kind: { type: String, enum: COMPONENT_KINDS, required: true },
    name: { type: String, required: true },
    amount: { type: Number, required: true },
  },
  { _id: false },
);

export interface SalaryStructureDoc {
  employee: mongoose.Types.ObjectId;
  basic: number;
  effectiveFrom: string;
  components: ComponentDoc[];
  updatedBy: mongoose.Types.ObjectId | null;
  updatedAt: Date;
}
const salaryStructureSchema = new mongoose.Schema<SalaryStructureDoc>(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    basic: { type: Number, required: true },
    effectiveFrom: { type: String, required: true },
    components: { type: [componentSchema], default: [] },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
salaryStructureSchema.index({ employee: 1 }, { unique: true });
export const SalaryStructure = mongoose.model<SalaryStructureDoc>(
  'SalaryStructure',
  salaryStructureSchema,
  'salaryStructures',
);

export interface RunLineDoc {
  employee: mongoose.Types.ObjectId;
  employedDays: number;
  basic: number;
  allowancesTotal: number;
  deductionsTotal: number;
  presentDays: number;
  absentDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  lateDays: number;
  absenceDeduction: number;
  adjustment: number;
  adjustmentNote: string | null;
  gross: number;
  net: number;
  components: ComponentDoc[];
}
const runLineSchema = new mongoose.Schema<RunLineDoc>(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    employedDays: { type: Number, required: true },
    basic: { type: Number, required: true },
    allowancesTotal: { type: Number, required: true },
    deductionsTotal: { type: Number, required: true },
    presentDays: { type: Number, required: true },
    absentDays: { type: Number, required: true },
    paidLeaveDays: { type: Number, required: true },
    unpaidLeaveDays: { type: Number, required: true },
    lateDays: { type: Number, required: true },
    absenceDeduction: { type: Number, default: 0 },
    adjustment: { type: Number, default: 0 },
    adjustmentNote: { type: String, default: null },
    gross: { type: Number, required: true },
    net: { type: Number, required: true },
    components: { type: [componentSchema], default: [] },
  },
  { _id: false },
);

export interface PayrollRunDoc {
  month: string;
  state: RunState;
  workingDays: number;
  daysInMonth: number;
  lines: RunLineDoc[];
  totalNet: number;
  createdBy: mongoose.Types.ObjectId | null;
  approvedBy: mongoose.Types.ObjectId | null;
  approvedAt: Date | null;
  paidBy: mongoose.Types.ObjectId | null;
  paidAt: Date | null;
  paidDate: string | null;
  paidMethod: SalaryMethod | null;
  expense: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}
const payrollRunSchema = new mongoose.Schema<PayrollRunDoc>(
  {
    month: { type: String, required: true },
    state: { type: String, enum: RUN_STATES, default: 'DRAFT' },
    workingDays: { type: Number, required: true },
    daysInMonth: { type: Number, required: true },
    lines: { type: [runLineSchema], default: [] },
    totalNet: { type: Number, required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    paidAt: { type: Date, default: null },
    paidDate: { type: String, default: null },
    paidMethod: { type: String, enum: [...SALARY_METHODS, null], default: null },
    expense: { type: mongoose.Schema.Types.ObjectId, ref: 'Expense', default: null },
  },
  { timestamps: true, versionKey: false },
);
payrollRunSchema.index({ month: 1 }, { unique: true });
export const PayrollRun = mongoose.model<PayrollRunDoc>('PayrollRun', payrollRunSchema, 'payrollRuns');
