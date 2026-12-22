import mongoose from 'mongoose';
import { DOC_STATUSES, PAYMENT_METHODS, type DocStatus, type PaymentMethod } from '@shared/enums';
import { voidInfoSchema, type VoidInfo } from '../purchases/purchase.model';

/**
 * schema.md §8 expenses (Inventory, FR-A8-01). Shop costs entered by hand by Admin or Manager.
 * Payroll is in the Engineering app, so no category here is a system one: `Salary` is ordinary.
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
    amount: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    method: { type: String, enum: PAYMENT_METHODS, required: true },
    note: { type: String, default: null },
    status: { type: String, enum: DOC_STATUSES, default: 'ACTIVE' },
    void: { type: voidInfoSchema, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, versionKey: false },
);
expenseSchema.index({ expenseNo: 1 }, { unique: true });
expenseSchema.index({ date: -1, category: 1 });
export const Expense = mongoose.model<ExpenseDoc>('Expense', expenseSchema, 'expenses');

/** The shop's starting categories (FR-A8-01; owner, 2026-12-22). All ordinary: renamed or switched off like any other. */
export const DEFAULT_EXPENSE_CATEGORIES = ['Rent', 'Utilities', 'Transport', 'Salary', 'Others'] as const;

/** Inserted once, into an empty collection, so a later rename or switch-off is never undone by the seed. */
export async function ensureExpenseCategories(): Promise<void> {
  if ((await ExpenseCategory.countDocuments({})) > 0) return;
  try {
    await ExpenseCategory.insertMany(
      DEFAULT_EXPENSE_CATEGORIES.map((name) => ({ name })),
      { ordered: false },
    );
  } catch (err) {
    // Two seeds at once: the other one inserted them first.
    if (!(err instanceof mongoose.mongo.MongoBulkWriteError && err.code === 11000)) throw err;
  }
}
