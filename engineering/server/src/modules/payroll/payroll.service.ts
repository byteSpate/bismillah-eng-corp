/**
 * Payroll (prd.md FR-B6, app-flow.md §6.5). Admin only, and nothing here ever notifies anyone
 * (FR-B6-01). A month's run is opened as a DRAFT from attendance and leave, adjusted and
 * regenerated while a draft, approved (locked), then marked paid, which posts one Salary expense.
 */
import mongoose, { type Types } from 'mongoose';
import { todayBizDate } from '@shared/dates';
import type {
  AdjustLineInput,
  MarkPaidInput,
  RunLineView,
  RunSummary,
  RunView,
  SalaryStructureInput,
  SalaryStructureView,
} from '@shared/schemas/payroll';
import { fromPaisa } from '@shared/units';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { nextDocNumber } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import { Attendance } from '../attendance/attendance.model';
import { datesOfMonth, dayKindOf } from '../attendance/day-rules';
import * as audit from '../audit/audit.service';
import { Employee, type EmployeeDoc } from '../employees/employee.model';
import {
  Expense,
  ExpenseCategory,
  SALARY_CATEGORY,
  ensureExpenseCategories,
} from '../expenses/expense.model';
import { datesBetween } from '../holidays/holidays.service';
import { LeaveRequest, LeaveType } from '../leave/leave.model';
import { chargedDates } from '../leave/leave-rules';
import * as settings from '../settings/settings.service';
import { lineMoney } from './payroll-calc';
import {
  PayrollRun,
  SalaryStructure,
  type PayrollRunDoc,
  type RunLineDoc,
  type SalaryStructureDoc,
} from './payroll.model';

type Id = Types.ObjectId;
type EmployeeRow = EmployeeDoc & { _id: Id };
type RunRow = PayrollRunDoc & { _id: Id };
const RUN = 'PayrollRun';
const rule = (message: string, path?: string): AppError =>
  new AppError('BUSINESS_RULE', message, path ? [{ path, message }] : undefined);
const invalid = (path: string, message: string): AppError =>
  new AppError('VALIDATION_FAILED', message, [{ path, message }]);
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const monthLabel = (month: string): string =>
  `${MONTHS[Number(month.slice(5, 7)) - 1] ?? ''} ${month.slice(0, 4)}`;
const ref = (e: Pick<EmployeeRow, '_id' | 'code' | 'name' | 'designation'>) => ({
  id: String(e._id),
  code: e.code,
  name: e.name,
  designation: e.designation,
});
const money = (paisa: number): string => fromPaisa(paisa);
/** fromPaisa takes no negatives: "-12.50". */
const signed = (paisa: number): string => (paisa < 0 ? `-${fromPaisa(-paisa)}` : fromPaisa(paisa));

// ── Salary structures ───────────────────────────────────────────────────────────────────────────

const structureView = (
  employee: EmployeeRow,
  s: (SalaryStructureDoc & { _id: Id }) | null,
): SalaryStructureView => {
  if (!s) return { employee: { ...ref(employee), isActive: employee.isActive }, structure: null };
  const allowances = s.components.filter((c) => c.kind === 'ALLOWANCE').reduce((t, c) => t + c.amount, 0);
  const deductions = s.components.filter((c) => c.kind === 'DEDUCTION').reduce((t, c) => t + c.amount, 0);
  return {
    employee: { ...ref(employee), isActive: employee.isActive },
    structure: {
      basic: money(s.basic),
      effectiveFrom: s.effectiveFrom,
      components: s.components.map((c) => ({ kind: c.kind, name: c.name, amount: money(c.amount) })),
      gross: money(s.basic + allowances),
      net: signed(s.basic + allowances - deductions),
      updatedAt: s.updatedAt.toISOString(),
    },
  };
};

/** Every employee, active first, with their structure or null. */
export async function listStructures(): Promise<SalaryStructureView[]> {
  const [employees, structures] = await Promise.all([
    Employee.find().sort({ isActive: -1, nameLower: 1 }).lean(),
    SalaryStructure.find().lean(),
  ]);
  const byEmployee = new Map(structures.map((s) => [String(s.employee), s]));
  return employees.map((e) => structureView(e, byEmployee.get(String(e._id)) ?? null));
}

export async function getStructure(employeeId: string): Promise<SalaryStructureView> {
  const employee = await Employee.findById(employeeId).lean();
  if (!employee) throw notFound('Employee');
  return structureView(employee, await SalaryStructure.findOne({ employee: employee._id }).lean());
}

export async function putStructure(
  employeeId: string,
  input: SalaryStructureInput,
  actor: Actor,
): Promise<SalaryStructureView> {
  const employee = await Employee.findById(employeeId).lean();
  if (!employee) throw notFound('Employee');
  const deductions = input.components.filter((c) => c.kind === 'DEDUCTION').reduce((t, c) => t + c.amount, 0);
  const allowances = input.components.filter((c) => c.kind === 'ALLOWANCE').reduce((t, c) => t + c.amount, 0);
  if (deductions > input.basic + allowances) throw invalid('components', 'Deductions are more than the pay.');
  await withTx(async (session) => {
    const before = await SalaryStructure.findOne({ employee: employee._id }).session(session).lean();
    await SalaryStructure.updateOne(
      { employee: employee._id },
      {
        $set: {
          basic: input.basic,
          effectiveFrom: input.effectiveFrom,
          components: input.components,
          updatedBy: actor.id,
        },
      },
      { upsert: true, session },
    );
    await audit.record(
      {
        actor: actor.id,
        action: before ? 'UPDATE' : 'CREATE',
        entity: 'SalaryStructure',
        entityId: employee._id,
        before: before ? { basic: money(before.basic), components: before.components.length } : undefined,
        after: { basic: money(input.basic), components: input.components.length },
      },
      session,
    );
  });
  return getStructure(employeeId);
}

// ── Building a month's lines ────────────────────────────────────────────────────────────────────

interface Built {
  workingDays: number;
  daysInMonth: number;
  lines: RunLineDoc[];
  skipped: EmployeeRow[];
}

/**
 * Attendance and leave → lines (app-flow.md §6.5, owner 2026-12-21): everyone employed some day of
 * the month who has a salary structure. A workday with no record yet (not closed, or in the future)
 * counts as present, as do check-ins still pending approval.
 */
async function build(
  month: string,
  keep: ReadonlyMap<string, Pick<RunLineDoc, 'adjustment' | 'adjustmentNote'>>,
): Promise<Built> {
  const dates = datesOfMonth(month);
  const first = dates[0] ?? `${month}-01`;
  const last = dates[dates.length - 1] ?? first;
  const [rules, holidays, pay] = await Promise.all([
    settings.get('attendance'),
    datesBetween(first, last),
    settings.get('payroll'),
  ]);
  const kind = (d: string) => dayKindOf(d, rules, holidays);
  const workingDays = dates.filter((d) => kind(d) === 'WORKDAY').length;

  const employees = await Employee.find({
    joinDate: { $lte: last },
    $or: [{ exitDate: null }, { exitDate: { $gte: first } }],
  })
    .sort({ nameLower: 1 })
    .lean();
  const ids = employees.map((e) => e._id);
  const [structures, records, leaves, types] = await Promise.all([
    SalaryStructure.find({ employee: { $in: ids } }).lean(),
    Attendance.find(
      { employee: { $in: ids }, date: { $gte: first, $lte: last } },
      { employee: 1, date: 1, status: 1 },
    ).lean(),
    LeaveRequest.find({
      employee: { $in: ids },
      status: 'APPROVED',
      startDate: { $lte: last },
      endDate: { $gte: first },
    }).lean(),
    LeaveType.find({}, { isPaid: 1, countsHolidays: 1 }).lean(),
  ]);
  const structureOf = new Map(structures.map((s) => [String(s.employee), s]));
  const typeOf = new Map(types.map((t) => [String(t._id), t]));

  const lines: RunLineDoc[] = [];
  const skipped: EmployeeRow[] = [];
  for (const e of employees) {
    const structure = structureOf.get(String(e._id));
    if (!structure) {
      skipped.push(e);
      continue;
    }
    const from = e.joinDate > first ? e.joinDate : first;
    const to = e.exitDate && e.exitDate < last ? e.exitDate : last;
    const employed = dates.filter((d) => d >= from && d <= to);
    const mine = new Map(records.filter((r) => r.employee.equals(e._id)).map((r) => [r.date, r.status]));
    let present = 0;
    let late = 0;
    let absent = 0;
    for (const d of employed) {
      const status = mine.get(d);
      if (status === 'PRESENT' || status === 'LATE') present += 1;
      if (status === 'LATE') late += 1;
      if (status === 'ABSENT') absent += 1;
      if (status === undefined && kind(d) === 'WORKDAY') present += 1;
    }
    let paidLeave = 0;
    let unpaidLeave = 0;
    for (const r of leaves.filter((l) => l.employee.equals(e._id))) {
      const type = typeOf.get(String(r.leaveType));
      const charged = chargedDates(r, type?.countsHolidays ?? false, kind).filter(
        (c) => c.date >= from && c.date <= to,
      );
      const total = charged.reduce((s, c) => s + c.weight, 0);
      if (type?.isPaid === false) unpaidLeave += total;
      else paidLeave += total;
    }
    const kept = keep.get(String(e._id));
    const adjustment = kept?.adjustment ?? 0;
    const m = lineMoney(
      structure,
      { employed: employed.length, inMonth: dates.length, absent, unpaidLeave },
      pay.absenceDeduction === 'PER_DAY_OF_GROSS',
      adjustment,
    );
    lines.push({
      employee: e._id,
      employedDays: employed.length,
      presentDays: present,
      absentDays: absent,
      paidLeaveDays: paidLeave,
      unpaidLeaveDays: unpaidLeave,
      lateDays: late,
      adjustment,
      adjustmentNote: kept?.adjustmentNote ?? null,
      ...m,
    });
  }
  return { workingDays, daysInMonth: dates.length, lines, skipped };
}

const totalOf = (lines: readonly RunLineDoc[]): number => lines.reduce((s, l) => s + l.net, 0);

// ── Views ───────────────────────────────────────────────────────────────────────────────────────

async function summaryOf(run: RunRow): Promise<RunSummary> {
  const expense = run.expense ? await Expense.findById(run.expense, { expenseNo: 1 }).lean() : null;
  return {
    id: String(run._id),
    month: run.month,
    state: run.state,
    workingDays: run.workingDays,
    daysInMonth: run.daysInMonth,
    lineCount: run.lines.length,
    totalNet: signed(run.totalNet),
    approvedAt: run.approvedAt?.toISOString() ?? null,
    paidAt: run.paidAt?.toISOString() ?? null,
    expenseNo: expense?.expenseNo ?? null,
  };
}

async function linesOf(run: RunRow): Promise<RunLineView[]> {
  const employees = await Employee.find(
    { _id: { $in: run.lines.map((l) => l.employee) } },
    { code: 1, name: 1, designation: 1 },
  ).lean();
  const byId = new Map(employees.map((e) => [String(e._id), ref(e)]));
  return run.lines.map((l) => ({
    employee: byId.get(String(l.employee)) ?? {
      id: String(l.employee),
      code: '',
      name: 'Unknown',
      designation: '',
    },
    employedDays: l.employedDays,
    basic: money(l.basic),
    allowancesTotal: money(l.allowancesTotal),
    deductionsTotal: money(l.deductionsTotal),
    presentDays: l.presentDays,
    absentDays: l.absentDays,
    paidLeaveDays: l.paidLeaveDays,
    unpaidLeaveDays: l.unpaidLeaveDays,
    lateDays: l.lateDays,
    absenceDeduction: money(l.absenceDeduction),
    adjustment: signed(l.adjustment),
    adjustmentNote: l.adjustmentNote,
    gross: money(l.gross),
    net: signed(l.net),
    components: l.components.map((c) => ({ kind: c.kind, name: c.name, amount: money(c.amount) })),
  }));
}

async function viewOf(run: RunRow, skipped?: readonly EmployeeRow[]): Promise<RunView> {
  const dates = datesOfMonth(run.month);
  const pendingApprovals = await Attendance.countDocuments({
    date: { $gte: dates[0] ?? '', $lte: dates[dates.length - 1] ?? '' },
    approval: 'PENDING',
  });
  let left = skipped;
  if (!left) {
    // Only a draft can still take them in; after approval the list is history.
    left = run.state === 'DRAFT' ? (await build(run.month, new Map())).skipped : [];
  }
  return {
    ...(await summaryOf(run)),
    lines: await linesOf(run),
    pendingApprovals,
    skipped: left.map(ref),
    paid: run.paidDate && run.paidMethod ? { date: run.paidDate, method: run.paidMethod } : null,
  };
}

async function load(id: string): Promise<RunRow> {
  const run = await PayrollRun.findById(id).lean();
  if (!run) throw notFound('Payroll run');
  return run;
}

// ── Runs ────────────────────────────────────────────────────────────────────────────────────────

export async function listRuns(): Promise<RunSummary[]> {
  const runs = await PayrollRun.find().sort({ month: -1 }).lean();
  return Promise.all(runs.map(summaryOf));
}

export async function getRun(id: string): Promise<RunView> {
  return viewOf(await load(id));
}

/** Opens a month as a DRAFT (owner 2026-12-21: the current month or one before it). */
export async function openRun(month: string, actor: Actor): Promise<RunView> {
  if (month > todayBizDate().slice(0, 7)) throw invalid('month', "That month hasn't started yet.");
  if (await PayrollRun.exists({ month }))
    throw new AppError('DUPLICATE', `${monthLabel(month)} is already open.`, [
      { path: 'month', message: 'Already open' },
    ]);
  const built = await build(month, new Map());
  try {
    const id = await withTx(async (session) => {
      const [run] = await PayrollRun.create(
        [
          {
            month,
            workingDays: built.workingDays,
            daysInMonth: built.daysInMonth,
            lines: built.lines,
            totalNet: totalOf(built.lines),
            createdBy: actor.id,
          },
        ],
        { session },
      );
      if (!run) throw new Error('payroll run was not created');
      await audit.record(
        {
          actor: actor.id,
          action: 'CREATE',
          entity: RUN,
          entityId: run._id,
          after: { month, lines: built.lines.length },
        },
        session,
      );
      return run._id;
    });
    return await viewOf(await load(String(id)), built.skipped);
  } catch (err) {
    if (err instanceof mongoose.mongo.MongoServerError && err.code === 11000) {
      throw new AppError('DUPLICATE', `${monthLabel(month)} is already open.`, [
        { path: 'month', message: 'Already open' },
      ]);
    }
    throw err;
  }
}

const locked = (run: RunRow): AppError =>
  rule(
    run.state === 'PAID'
      ? 'This month is paid; it can only be read.'
      : 'This month is approved; its lines are locked.',
  );

/** Rebuilds a draft from today's attendance and leave, keeping each person's adjustment. */
export async function regenerate(id: string, actor: Actor): Promise<RunView> {
  const run = await load(id);
  if (run.state !== 'DRAFT') throw locked(run);
  const built = await build(run.month, new Map(run.lines.map((l) => [String(l.employee), l])));
  await withTx(async (session) => {
    const done = await PayrollRun.updateOne(
      { _id: run._id, state: 'DRAFT' },
      {
        $set: {
          workingDays: built.workingDays,
          daysInMonth: built.daysInMonth,
          lines: built.lines,
          totalNet: totalOf(built.lines),
        },
      },
      { session },
    );
    if (done.matchedCount === 0) throw locked(run);
    await audit.record(
      {
        actor: actor.id,
        action: 'UPDATE',
        entity: RUN,
        entityId: run._id,
        after: { regenerated: true, lines: built.lines.length },
      },
      session,
    );
  });
  return viewOf(await load(id), built.skipped);
}

export async function adjustLine(
  id: string,
  employeeId: string,
  input: AdjustLineInput,
  actor: Actor,
): Promise<RunView> {
  const run = await load(id);
  if (run.state !== 'DRAFT') throw locked(run);
  const line = run.lines.find((l) => String(l.employee) === employeeId);
  if (!line) throw notFound('Payroll line');
  const net = line.net - line.adjustment + input.adjustment;
  if (net < 0) throw invalid('adjustment', 'That takes the pay below zero.');
  const lines = run.lines.map((l) =>
    l === line
      ? {
          ...l,
          adjustment: input.adjustment,
          adjustmentNote: input.adjustment === 0 ? null : (input.adjustmentNote ?? null),
          net,
        }
      : l,
  );
  await withTx(async (session) => {
    const done = await PayrollRun.updateOne(
      { _id: run._id, state: 'DRAFT' },
      { $set: { lines, totalNet: totalOf(lines) } },
      { session },
    );
    if (done.matchedCount === 0) throw locked(run);
    await audit.record(
      {
        actor: actor.id,
        action: 'UPDATE',
        entity: RUN,
        entityId: run._id,
        before: { employee: employeeId, adjustment: signed(line.adjustment) },
        after: {
          employee: employeeId,
          adjustment: signed(input.adjustment),
          note: input.adjustmentNote ?? null,
        },
      },
      session,
    );
  });
  return viewOf(await load(id));
}

export async function approve(id: string, actor: Actor): Promise<RunView> {
  const run = await load(id);
  if (run.state !== 'DRAFT') throw new AppError('ALREADY_DECIDED', 'This month was already approved.');
  if (run.lines.length === 0) throw rule('There is nobody to pay; add salary structures first.');
  if (run.lines.some((l) => l.net < 0)) throw rule('Someone’s pay is below zero; adjust it first.');
  await withTx(async (session) => {
    const done = await PayrollRun.updateOne(
      { _id: run._id, state: 'DRAFT' },
      { $set: { state: 'APPROVED', approvedBy: actor.id, approvedAt: new Date() } },
      { session },
    );
    if (done.matchedCount === 0) throw new AppError('ALREADY_DECIDED', 'This month was already approved.');
    await audit.record(
      {
        actor: actor.id,
        action: 'APPROVE',
        entity: RUN,
        entityId: run._id,
        after: { totalNet: signed(run.totalNet) },
      },
      session,
    );
  });
  return viewOf(await load(id));
}

/** Marks an approved month paid and posts its one Salary expense (schema.md §8, §11). */
export async function markPaid(id: string, input: MarkPaidInput, actor: Actor): Promise<RunView> {
  const run = await load(id);
  if (run.state === 'PAID') throw new AppError('ALREADY_DECIDED', 'This month is already paid.');
  if (run.state !== 'APPROVED') throw rule('Approve the month before marking it paid.');
  if (input.date > todayBizDate()) throw invalid('date', "The date can't be in the future.");
  if (input.date < `${run.month}-01`) throw invalid('date', 'Pay is made after the month starts.');
  await ensureExpenseCategories();
  const category = await ExpenseCategory.findOne({ name: SALARY_CATEGORY }).lean();
  if (!category) throw new Error('Salary expense category is missing');
  await withTx(async (session) => {
    const expenseNo = await nextDocNumber('EEX', input.date.slice(0, 4), session);
    const [expense] = await Expense.create(
      [
        {
          expenseNo,
          date: input.date,
          category: category._id,
          amount: run.totalNet,
          method: input.method,
          note: `Salary, ${monthLabel(run.month)}`,
          payrollRun: run._id,
          createdBy: actor.id,
        },
      ],
      { session },
    );
    if (!expense) throw new Error('salary expense was not created');
    const done = await PayrollRun.updateOne(
      { _id: run._id, state: 'APPROVED' },
      {
        $set: {
          state: 'PAID',
          paidBy: actor.id,
          paidAt: new Date(),
          paidDate: input.date,
          paidMethod: input.method,
          expense: expense._id,
        },
      },
      { session },
    );
    if (done.matchedCount === 0) throw new AppError('ALREADY_DECIDED', 'This month is already paid.');
    await audit.record(
      {
        actor: actor.id,
        action: 'CREATE',
        entity: 'Expense',
        entityId: expense._id,
        after: { expenseNo, amount: signed(run.totalNet), payrollRun: run.month },
      },
      session,
    );
    await audit.record(
      {
        actor: actor.id,
        action: 'UPDATE',
        entity: RUN,
        entityId: run._id,
        before: { state: 'APPROVED' },
        after: { state: 'PAID', date: input.date, method: input.method },
      },
      session,
    );
  });
  return viewOf(await load(id));
}

export const paySheetDate = (run: Pick<RunView, 'month' | 'paid'>): string => {
  const dates = datesOfMonth(run.month);
  return run.paid?.date ?? dates[dates.length - 1] ?? `${run.month}-01`;
};
