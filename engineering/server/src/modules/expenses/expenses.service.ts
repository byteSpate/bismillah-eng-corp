/**
 * Engineering expenses (FR-B7-03, app-flow.md §5.2a): office and job costs entered by hand, plus the
 * Salary expense payroll posts when a month is marked paid. An expense has a money effect, so it is
 * voided, never edited or deleted. Categories are renamed or switched off, never deleted.
 */
import mongoose, { type Types } from 'mongoose';
import { todayBizDate } from '@shared/dates';
import type {
  CategoryInput,
  CategoryUpdate,
  CategoryView,
  ExpenseInput,
  ExpenseListQuery,
  ExpenseView,
  ExpenseVoidInput,
} from '@shared/schemas/expenses';
import { fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { PayrollRun } from '../payroll/payroll.model';
import { User } from '../users/user.model';
import { Expense, ExpenseCategory, type ExpenseCategoryDoc, type ExpenseDoc } from './expense.model';

type Id = Types.ObjectId;
const CATEGORY = 'ExpenseCategory';
const EXPENSE = 'Expense';
const oid = (id: string): Id => new mongoose.Types.ObjectId(id);
const isDuplicate = (err: unknown): boolean =>
  err instanceof mongoose.mongo.MongoServerError && err.code === 11000;
const nameTaken = (): AppError =>
  new AppError('DUPLICATE', 'A category with that name already exists.', [
    { path: 'name', message: 'Already used' },
  ]);

// ── Categories ──────────────────────────────────────────────────────────────────────────────────

const categoryView = (c: ExpenseCategoryDoc & { _id: Id }): CategoryView => ({
  id: String(c._id),
  name: c.name,
  isSystem: c.isSystem,
  isActive: c.isActive,
});

/** Active first, then by name. */
export async function listCategories(): Promise<CategoryView[]> {
  const rows = await ExpenseCategory.find({}).sort({ isActive: -1, name: 1 }).lean();
  return rows.map(categoryView);
}

export async function createCategory(input: CategoryInput, actor: Actor): Promise<CategoryView> {
  try {
    const id = await withTx(async (session) => {
      const [c] = await ExpenseCategory.create([{ name: input.name }], { session });
      if (!c) throw new Error('category was not created');
      await audit.record(
        { actor: actor.id, action: 'CREATE', entity: CATEGORY, entityId: c._id, after: { name: input.name } },
        session,
      );
      return c._id;
    });
    const saved = await ExpenseCategory.findById(id).lean();
    if (!saved) throw notFound('Category');
    return categoryView(saved);
  } catch (err) {
    if (isDuplicate(err)) throw nameTaken();
    throw err;
  }
}

/** Rename or switch off. The system Salary category stays as it is: payroll posts to it. */
export async function updateCategory(id: string, input: CategoryUpdate, actor: Actor): Promise<CategoryView> {
  try {
    await withTx(async (session) => {
      const before = await ExpenseCategory.findById(id).session(session).lean();
      if (!before) throw notFound('Category');
      if (before.isSystem)
        throw new AppError(
          'BUSINESS_RULE',
          `${before.name} is used by payroll; it can't be renamed or switched off.`,
        );
      await ExpenseCategory.updateOne({ _id: before._id }, { $set: input }, { session });
      await audit.record(
        {
          actor: actor.id,
          action: 'UPDATE',
          entity: CATEGORY,
          entityId: before._id,
          before: { name: before.name, isActive: before.isActive },
          after: input,
        },
        session,
      );
    });
  } catch (err) {
    if (isDuplicate(err)) throw nameTaken();
    throw err;
  }
  const saved = await ExpenseCategory.findById(id).lean();
  if (!saved) throw notFound('Category');
  return categoryView(saved);
}

// ── Expenses ────────────────────────────────────────────────────────────────────────────────────

type ExpenseRow = ExpenseDoc & { _id: Id };

async function viewsOf(rows: ExpenseRow[]): Promise<ExpenseView[]> {
  const ids = (pick: (r: ExpenseRow) => Id | null | undefined): Id[] =>
    rows.map(pick).filter((x): x is Id => Boolean(x));
  const [categories, runs, users] = await Promise.all([
    ExpenseCategory.find({ _id: { $in: ids((r) => r.category) } }).lean(),
    PayrollRun.find({ _id: { $in: ids((r) => r.payrollRun) } }, { month: 1 }).lean(),
    User.find({ _id: { $in: [...ids((r) => r.createdBy), ...ids((r) => r.void?.by)] } }, { name: 1 }).lean(),
  ]);
  const nameOf = (u: Id | null | undefined): string | null =>
    u ? (users.find((x) => String(x._id) === String(u))?.name ?? null) : null;
  return rows.map((r) => {
    const c = categories.find((x) => String(x._id) === String(r.category));
    const run = r.payrollRun ? runs.find((x) => String(x._id) === String(r.payrollRun)) : undefined;
    return {
      id: String(r._id),
      expenseNo: r.expenseNo,
      date: r.date,
      category: { id: String(r.category), name: c?.name ?? '?', isSystem: c?.isSystem ?? false },
      amount: fromPaisa(r.amount),
      method: r.method,
      note: r.note,
      payrollRun: run ? { id: String(run._id), month: run.month } : null,
      status: r.status,
      void: r.void
        ? { reason: r.void.reason, by: nameOf(r.void.by) ?? 'Unknown', at: r.void.at.toISOString() }
        : null,
      createdBy: nameOf(r.createdBy),
      createdAt: r.createdAt.toISOString(),
    };
  });
}

export async function list(q: ExpenseListQuery): Promise<{ rows: ExpenseView[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.categoryId) filter.category = oid(q.categoryId);
  if (q.method) filter.method = q.method;
  if (q.status) filter.status = q.status;
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.q) {
    const text = escapeRegex(q.q);
    filter.$or = [{ expenseNo: new RegExp(`^${text.toUpperCase()}`) }, { note: new RegExp(text, 'i') }];
  }
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    Expense.find(filter).sort({ date: -1, createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Expense.countDocuments(filter),
  ]);
  return { rows: await viewsOf(rows), total };
}

export async function get(id: string): Promise<ExpenseView> {
  const row = await Expense.findById(id).lean();
  if (!row) throw notFound('Expense');
  const [view] = await viewsOf([row]);
  if (!view) throw notFound('Expense');
  return view;
}

/** A hand entry: an active, non-system category, a date not in the future. */
export async function record(input: ExpenseInput, actor: Actor): Promise<ExpenseView> {
  if (input.date > todayBizDate()) {
    throw new AppError('VALIDATION_FAILED', "The date can't be in the future.", [
      { path: 'date', message: 'In the future' },
    ]);
  }
  const id = await withTx(async (session) => {
    const category = await ExpenseCategory.findById(input.categoryId).session(session).lean();
    if (!category)
      throw new AppError('VALIDATION_FAILED', 'Pick a category.', [
        { path: 'categoryId', message: 'Not found' },
      ]);
    if (!category.isActive) {
      throw new AppError('VALIDATION_FAILED', `${category.name} is switched off.`, [
        { path: 'categoryId', message: 'Switched off' },
      ]);
    }
    if (category.isSystem) {
      throw new AppError(
        'VALIDATION_FAILED',
        `${category.name} is posted by payroll when a month is marked paid.`,
        [{ path: 'categoryId', message: 'Posted by payroll' }],
      );
    }
    const expenseNo = await nextDocNumber('EXP', input.date.slice(0, 4), session);
    const [e] = await Expense.create(
      [
        {
          expenseNo,
          date: input.date,
          category: category._id,
          amount: input.amount,
          method: input.method,
          note: input.note ?? null,
          createdBy: actor.id,
        },
      ],
      { session },
    );
    if (!e) throw new Error('expense was not created');
    await audit.record(
      {
        actor: actor.id,
        action: 'CREATE',
        entity: EXPENSE,
        entityId: e._id,
        after: { expenseNo, amount: input.amount, category: category.name },
      },
      session,
    );
    return e._id;
  });
  return get(String(id));
}

/** Admin voids a hand entry with a reason. Payroll's Salary expense goes with its month, so it can't be voided here. */
export async function voidExpense(id: string, input: ExpenseVoidInput, actor: Actor): Promise<ExpenseView> {
  await withTx(async (session) => {
    const e = await Expense.findById(id).session(session).lean();
    if (!e) throw notFound('Expense');
    if (e.payrollRun)
      throw new AppError('BUSINESS_RULE', 'This is a paid payroll month; it can’t be voided here.');
    const res = await Expense.updateOne(
      { _id: e._id, status: 'ACTIVE' },
      { $set: { status: 'VOIDED', void: { reason: input.reason, by: oid(actor.id), at: new Date() } } },
      { session },
    );
    if (res.modifiedCount !== 1) throw new AppError('BUSINESS_RULE', 'This expense is already voided.');
    await audit.record(
      {
        actor: actor.id,
        action: 'VOID',
        entity: EXPENSE,
        entityId: e._id,
        reason: input.reason,
        before: { expenseNo: e.expenseNo, amount: fromPaisa(e.amount) },
      },
      session,
    );
  });
  return get(id);
}
