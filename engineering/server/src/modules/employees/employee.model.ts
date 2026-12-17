import mongoose from 'mongoose';
import { EMPLOYMENT_TYPES, GENDERS, WORK_UNITS, type EmploymentType, type Gender, type WorkUnit } from '@shared/enums';

/** schema.md §10 employees: every staff member, showroom included. Codes `EMP-…`. */
export interface EmployeeDoc {
  code: string;
  name: string;
  nameLower: string;
  phone: string;
  email: string | null;
  designation: string;
  workUnit: WorkUnit;
  manager: mongoose.Types.ObjectId | null;
  employmentType: EmploymentType;
  gender: Gender;
  joinDate: string;
  exitDate: string | null;
  isActive: boolean;
  selfCheckInAllowed: boolean;
  deviceUserId: string | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const employeeSchema = new mongoose.Schema<EmployeeDoc>(
  {
    code: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    nameLower: { type: String, required: true },
    phone: { type: String, required: true },
    email: { type: String, default: null },
    designation: { type: String, required: true },
    workUnit: { type: String, enum: WORK_UNITS, required: true },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
    employmentType: { type: String, enum: EMPLOYMENT_TYPES, required: true },
    gender: { type: String, enum: GENDERS, required: true },
    joinDate: { type: String, required: true },
    exitDate: { type: String, default: null },
    isActive: { type: Boolean, default: true },
    selfCheckInAllowed: { type: Boolean, default: true },
    deviceUserId: { type: String, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
employeeSchema.index({ code: 1 }, { unique: true });
// Unique only where set: a sparse index would still count the many nulls.
employeeSchema.index({ deviceUserId: 1 }, { unique: true, partialFilterExpression: { deviceUserId: { $type: 'string' } } });
employeeSchema.index({ manager: 1, isActive: 1 });
employeeSchema.index({ workUnit: 1, isActive: 1 });
employeeSchema.index({ nameLower: 1 });

export const Employee = mongoose.model<EmployeeDoc>('Employee', employeeSchema, 'employees');
