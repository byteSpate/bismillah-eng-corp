import mongoose from 'mongoose';
import { DOC_STATUSES, PAYMENT_METHODS, type DocStatus, type PaymentMethod } from '@shared/enums';
import { voidInfoSchema, type VoidInfo } from '../../lib/void-info';

/**
 * schema.md §8 expenses (Engineering). Built minimal in M5 so payroll can post its Salary expense
 * (owner, 2026-12-21); M6 adds the page, hand entries, category upkeep and void.
 */
export interface ExpenseCategoryDoc {
  name: string;
  isSystem: boolean;
  isActive: boolean;
}
const expenseCategorySchema = new mongoose.Schema<ExpenseCategoryDoc>(
  {
    name: { type: String, required: true, trim: true },
    isSystem: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
);
expenseCategorySchema.index({ name: 1 }, { unique: true });
export const ExpenseCategory = mongoose.model<ExpenseCategoryDoc>(
  'ExpenseCategory',
  expenseCategorySchema,
  'expenseCategories',
);

export interface ExpenseDoc {
  expenseNo: string;
  date: string;
  category: mongoose.Types.ObjectId;
  amount: number;
  method: PaymentMethod;
  note: string | null;
  payrollRun: mongoose.Types.ObjectId | null;
  status: DocStatus;
  void: VoidInfo | null;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
}
const expenseSchema = new mongoose.Schema<ExpenseDoc>(
  {
    expenseNo: { type: String, required: true },
    date: { type: String, required: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'ExpenseCategory', required: true },
    amount: { type: Number, required: true },
    method: { type: String, enum: PAYMENT_METHODS, required: true },
    note: { type: String, default: null },
    payrollRun: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollRun', default: null },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    void: { type: voidInfoSchema, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
expenseSchema.index({ expenseNo: 1 }, { unique: true });
expenseSchema.index({ date: -1, category: 1 });
expenseSchema.index(
  { payrollRun: 1 },
  { unique: true, partialFilterExpression: { payrollRun: { $type: 'objectId' } } },
);
export const Expense = mongoose.model<ExpenseDoc>('Expense', expenseSchema, 'expenses');

export const SALARY_CATEGORY = 'Salary';

/** The system Salary category that payroll posts to, inserted once; rows from before M6 get the `isActive` flag. */
export async function ensureExpenseCategories(): Promise<void> {
  await ExpenseCategory.updateOne(
    { name: SALARY_CATEGORY },
    { $setOnInsert: { name: SALARY_CATEGORY, isSystem: true, isActive: true } },
    { upsert: true },
  );
  await ExpenseCategory.updateMany({ isActive: { $exists: false } }, { $set: { isActive: true } });
}
