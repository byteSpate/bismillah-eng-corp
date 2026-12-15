import mongoose from 'mongoose';
import { ROLES, type Role } from '@shared/enums';

export interface UserDoc {
  name: string;
  phone: string;
  email: string | null;
  passwordHash: string;
  role: Role;
  /** Engineering: the employee record this login belongs to (linked from M5; Admin may have none). */
  employee: mongoose.Types.ObjectId | null;
  isActive: boolean;
  mustChangePassword: boolean;
  tokenVersion: number;
  failedLoginCount: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new mongoose.Schema<UserDoc>(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, unique: true },
    email: { type: String, default: null },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ROLES, required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', default: null },
    isActive: { type: Boolean, default: true },
    mustChangePassword: { type: Boolean, default: true },
    tokenVersion: { type: Number, default: 0 },
    failedLoginCount: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
// email: unique when present (schema.md: unique, sparse).
userSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });
// employee: one login per employee (schema.md: unique, sparse).
userSchema.index({ employee: 1 }, { unique: true, partialFilterExpression: { employee: { $type: 'objectId' } } });
userSchema.index({ role: 1, isActive: 1 });

export const User = mongoose.model<UserDoc>('User', userSchema, 'users');
