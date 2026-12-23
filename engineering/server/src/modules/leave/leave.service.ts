/**
 * Leave (prd.md FR-B5, app-flow.md §6.4, trd.md §6.4 HR). An employee applies; their Manager (or
 * Admin) approves or rejects; approval uses the balance and marks the attendance days On leave.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { formatBizDate, todayBizDate } from '@shared/dates';
import type {
  LeaveBalanceView,
  LeaveListQuery,
  LeavePreview,
  LeaveRequestInput,
  LeaveRequestView,
  LeaveTypeView,
  UpdateLeaveTypeInput,
} from '@shared/schemas/leave';
import type { Role } from '@shared/enums';
import { can } from '@shared/permissions';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { pageWindow } from '../../lib/pagination';
import type { Actor } from '../../middlewares/authenticate';
import { Attendance } from '../attendance/attendance.model';
import { dayKindOf, statusOf } from '../attendance/day-rules';
import * as audit from '../audit/audit.service';
import { Employee, type EmployeeDoc } from '../employees/employee.model';
import { linkedEmployeeOf, visibleEmployeeIds } from '../employees/team';
import { datesBetween } from '../holidays/holidays.service';
import { Notification } from '../notifications/notification.model';
import * as settings from '../settings/settings.service';
import { User } from '../users/user.model';
import {
  LeaveBalance,
  LeaveRequest,
  LeaveType,
  type LeaveRequestDoc,
  type LeaveTypeDoc,
} from './leave.model';
import {
  accruedDays,
  chargedDates,
  floorHalf,
  monthsBetween,
  sumWeights,
  type LeaveSpan,
} from './leave-rules';

type Id = Types.ObjectId;
type TypeRow = LeaveTypeDoc & { _id: Id };
type RequestRow = LeaveRequestDoc & { _id: Id };
type EmployeeRow = EmployeeDoc & { _id: Id };

const REQUEST = 'LeaveRequest';
const rule = (message: string, path?: string): AppError =>
  new AppError('BUSINESS_RULE', message, path ? [{ path, message }] : undefined);
const invalid = (path: string, message: string): AppError =>
  new AppError('VALIDATION_FAILED', message, [{ path, message }]);
const days = (n: number): string => `${String(n)} day${n === 1 ? '' : 's'}`;

// ── Leave types ─────────────────────────────────────────────────────────────────────────────────

const typeView = (t: TypeRow): LeaveTypeView => ({
  id: String(t._id),
  code: t.code,
  name: t.name,
  isPaid: t.isPaid,
  annualQuota: t.annualQuota,
  carryForwardPct: t.carryForwardPct,
  maxConsecutive: t.maxConsecutive,
  allowsBackdating: t.allowsBackdating,
  allowsHalfDay: t.allowsHalfDay,
  countsHolidays: t.countsHolidays,
  accrualBasis: t.accrualBasis,
  minServiceMonths: t.minServiceMonths,
  maxAccrual: t.maxAccrual,
  genderRestriction: t.genderRestriction,
  isActive: t.isActive,
});
const ORDER = ['CASUAL', 'SICK', 'EARNED', 'MATERNITY', 'UNPAID'];
const byOrder = (a: TypeRow, b: TypeRow) => ORDER.indexOf(a.code) - ORDER.indexOf(b.code);

export async function listTypes(): Promise<LeaveTypeView[]> {
  return (await LeaveType.find().lean()).sort(byOrder).map(typeView);
}

export async function updateType(
  id: string,
  input: UpdateLeaveTypeInput,
  actor: Actor,
): Promise<LeaveTypeView> {
  try {
    return await withTx(async (session) => {
      const doc = await LeaveType.findById(id).session(session);
      if (!doc) throw notFound('Leave type');
      const before = typeView(doc.toObject());
      doc.set(input);
      await doc.save({ session });
      await audit.record(
        { actor: actor.id, action: 'UPDATE', entity: 'LeaveType', entityId: doc._id, before, after: input },
        session,
      );
      return typeView(doc.toObject());
    });
  } catch (err) {
    if (err instanceof mongoose.mongo.MongoServerError && err.code === 11000) {
      throw new AppError('DUPLICATE', 'Another leave type has that name.', [
        { path: 'name', message: 'Name already used' },
      ]);
    }
    throw err;
  }
}

// ── Balances ────────────────────────────────────────────────────────────────────────────────────

async function daysWorked(employee: Id, year: number): Promise<number> {
  return Attendance.countDocuments({
    employee,
    date: { $gte: `${String(year)}-01-01`, $lte: `${String(year)}-12-31` },
    status: { $in: ['PRESENT', 'LATE'] },
  });
}

interface Balance {
  accrued: number;
  carriedIn: number;
  used: number;
  pending: number;
  available: number | null;
}

/** One balance, computed now. `excludeRequest`: a pending request not to count as reserved. */
async function balanceOf(
  employee: EmployeeRow,
  type: TypeRow,
  year: number,
  excludeRequest?: Id,
  session?: ClientSession,
): Promise<Balance> {
  const stored = await LeaveBalance.findOne({ employee: employee._id, leaveType: type._id, year })
    .session(session ?? null)
    .lean();
  const carriedIn = stored?.carriedIn ?? 0;
  const used = stored?.used ?? 0;
  const worked = type.accrualBasis === 'EARNED_BY_DAYS_WORKED' ? await daysWorked(employee._id, year) : 0;
  const accrued = accruedDays(type, employee.joinDate, year, carriedIn, worked);
  const pendingRows = await LeaveRequest.find(
    {
      employee: employee._id,
      leaveType: type._id,
      status: 'PENDING',
      startDate: { $gte: `${String(year)}-01-01`, $lte: `${String(year)}-12-31` },
      ...(excludeRequest ? { _id: { $ne: excludeRequest } } : {}),
    },
    { chargedDays: 1 },
  )
    .session(session ?? null)
    .lean();
  const pending = pendingRows.reduce((s, r) => s + r.chargedDays, 0);
  return {
    accrued,
    carriedIn,
    used,
    pending,
    available: type.isPaid ? accrued + carriedIn - used - pending : null,
  };
}

async function balancesFor(employee: EmployeeRow, year: number): Promise<LeaveBalanceView[]> {
  const types = (await LeaveType.find().lean()).sort(byOrder);
  const used = new Set(
    (await LeaveBalance.find({ employee: employee._id, year }, { leaveType: 1 }).lean()).map((b) =>
      String(b.leaveType),
    ),
  );
  const out: LeaveBalanceView[] = [];
  for (const t of types) {
    if (!t.isActive && !used.has(String(t._id))) continue;
    if (t.genderRestriction && t.genderRestriction !== employee.gender) continue;
    const b = await balanceOf(employee, t, year);
    out.push({ leaveType: { id: String(t._id), code: t.code, name: t.name, isPaid: t.isPaid }, year, ...b });
  }
  return out;
}

const thisYear = (): number => Number(todayBizDate().slice(0, 4));

export async function myBalances(actor: Actor, year = thisYear()): Promise<LeaveBalanceView[]> {
  const me = await linkedEmployeeOf(actor.id);
  const employee = me ? await Employee.findById(me).lean() : null;
  return employee ? balancesFor(employee, year) : [];
}

export async function balances(
  employeeId: string,
  actor: Actor,
  year = thisYear(),
): Promise<LeaveBalanceView[]> {
  const visible = await visibleEmployeeIds(actor, 'leave');
  if (visible && !visible.some((v) => String(v) === employeeId)) throw notFound('Employee');
  const employee = await Employee.findById(employeeId).lean();
  if (!employee) throw notFound('Employee');
  return balancesFor(employee, year);
}

// ── Checks shared by preview, apply and approve ─────────────────────────────────────────────────

interface Checked {
  type: TypeRow;
  chargedDays: number;
  available: number | null;
  year: number;
  dates: { date: string; weight: number }[];
}

async function check(
  employee: EmployeeRow,
  input: LeaveSpan & { leaveTypeId: string },
  excludeRequest?: Id,
): Promise<Checked> {
  const type = await LeaveType.findById(input.leaveTypeId).lean();
  if (!type?.isActive) throw invalid('leaveTypeId', 'Pick a leave type.');
  if (!employee.isActive) throw rule('Your employee record is inactive; ask Admin.');
  if (type.genderRestriction && type.genderRestriction !== employee.gender)
    throw rule(`${type.name} leave isn't available to you.`, 'leaveTypeId');
  if (
    type.minServiceMonths > 0 &&
    monthsBetween(employee.joinDate, input.startDate) < type.minServiceMonths
  ) {
    throw rule(`${type.name} leave needs ${String(type.minServiceMonths)} months of service.`, 'leaveTypeId');
  }
  if (!type.allowsHalfDay && (input.startSession !== 'FIRST_HALF' || input.endSession !== 'SECOND_HALF')) {
    throw invalid('startSession', `${type.name} leave is taken in whole days.`);
  }
  if (!excludeRequest && input.startDate < todayBizDate() && !type.allowsBackdating)
    throw rule(`${type.name} leave can't start in the past.`, 'startDate');
  if (input.startDate < employee.joinDate) throw invalid('startDate', 'That is before your join date.');

  const [rules, holidays] = await Promise.all([
    settings.get('attendance'),
    datesBetween(input.startDate, input.endDate),
  ]);
  const dates = chargedDates(input, type.countsHolidays, (d) => dayKindOf(d, rules, holidays));
  const chargedDays = sumWeights(dates);
  if (chargedDays === 0) throw rule('Those days are all weekends or holidays.', 'endDate');
  if (type.maxConsecutive !== null && chargedDays > type.maxConsecutive) {
    throw rule(`${type.name} leave is at most ${days(type.maxConsecutive)} at a time.`, 'endDate');
  }
  const overlap = await LeaveRequest.exists({
    employee: employee._id,
    status: { $in: ['PENDING', 'APPROVED'] },
    startDate: { $lte: input.endDate },
    endDate: { $gte: input.startDate },
    ...(excludeRequest ? { _id: { $ne: excludeRequest } } : {}),
  });
  if (overlap) throw rule('You already have leave on some of those days.', 'startDate');

  const year = Number(input.startDate.slice(0, 4));
  const { available } = await balanceOf(employee, type, year, excludeRequest);
  if (available !== null && chargedDays > available)
    throw rule(`You have ${days(Math.max(0, available))} of ${type.name} left.`, 'leaveTypeId');
  return { type, chargedDays, available, year, dates };
}

async function selfEmployee(actor: Actor): Promise<EmployeeRow> {
  const me = await linkedEmployeeOf(actor.id);
  const employee = me ? await Employee.findById(me).lean() : null;
  if (!employee) throw rule("Your login isn't linked to an employee yet; ask Admin.");
  return employee;
}

export async function preview(
  actor: Actor,
  input: LeaveSpan & { leaveTypeId: string },
): Promise<LeavePreview> {
  const { chargedDays, available, year } = await check(await selfEmployee(actor), input);
  return { chargedDays, available, year };
}

// ── Views and notifications ─────────────────────────────────────────────────────────────────────

async function viewsOf(rows: readonly RequestRow[]): Promise<LeaveRequestView[]> {
  const [employees, types] = await Promise.all([
    Employee.find({ _id: { $in: rows.map((r) => r.employee) } }, { code: 1, name: 1 }).lean(),
    LeaveType.find({ _id: { $in: rows.map((r) => r.leaveType) } }, { code: 1, name: 1 }).lean(),
  ]);
  const e = new Map(employees.map((x) => [String(x._id), { id: String(x._id), code: x.code, name: x.name }]));
  const t = new Map(types.map((x) => [String(x._id), { id: String(x._id), code: x.code, name: x.name }]));
  return rows.map((r) => ({
    id: String(r._id),
    employee: e.get(String(r.employee)) ?? { id: String(r.employee), code: '', name: 'Unknown' },
    leaveType: t.get(String(r.leaveType)) ?? { id: String(r.leaveType), code: 'UNPAID', name: 'Unknown' },
    startDate: r.startDate,
    endDate: r.endDate,
    startSession: r.startSession,
    endSession: r.endSession,
    chargedDays: r.chargedDays,
    reason: r.reason,
    status: r.status,
    decisionNote: r.decisionNote,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

async function viewById(id: Id | string): Promise<LeaveRequestView> {
  const row = await LeaveRequest.findById(id).lean();
  if (!row) throw notFound('Leave request');
  const [view] = await viewsOf([row]);
  if (!view) throw notFound('Leave request');
  return view;
}

const spanText = (r: Pick<LeaveRequestDoc, 'startDate' | 'endDate'>): string =>
  r.startDate === r.endDate
    ? formatBizDate(r.startDate)
    : `${formatBizDate(r.startDate)} to ${formatBizDate(r.endDate)}`;

/** The employee's manager's login, or every active Admin when there is none (app-flow.md §6.4). */
async function approverLogins(employee: EmployeeRow): Promise<{ _id: Id; role: Role }[]> {
  if (employee.manager) {
    const login = await User.findOne(
      { employee: employee.manager, isActive: true, role: { $in: ['MANAGER', 'ADMIN'] } },
      { _id: 1, role: 1 },
    ).lean();
    if (login) return [login];
  }
  return User.find({ role: 'ADMIN', isActive: true }, { _id: 1, role: 1 }).lean();
}

async function tellEmployee(
  employee: Id,
  title: string,
  body: string | null,
  session: ClientSession,
): Promise<void> {
  const login = await User.findOne({ employee, isActive: true }, { _id: 1 }).lean();
  if (login)
    await Notification.create([{ user: login._id, kind: 'LEAVE_DECIDED', title, body, link: '/me/leave' }], {
      session,
    });
}

// ── Attendance days (FR-B5-03: approved leave shows as On leave) ────────────────────────────────

async function markAttendance(
  request: RequestRow,
  dates: readonly { date: string }[],
  session: ClientSession,
): Promise<void> {
  for (const { date } of dates) {
    const day = await Attendance.findOne({ employee: request.employee, date }).session(session).lean();
    if (day?.checkInAt) {
      // Checked in anyway: the day stays Present (app-flow.md §6.1); Admin decides about the leave.
      await Attendance.updateOne({ _id: day._id }, { $set: { leaveRequest: request._id } }, { session });
    } else if (day) {
      await Attendance.updateOne(
        { _id: day._id },
        { $set: { status: 'ON_LEAVE', leaveRequest: request._id, lateMinutes: 0 } },
        { session },
      );
    } else {
      await Attendance.create(
        [
          {
            employee: request.employee,
            date,
            status: 'ON_LEAVE',
            source: 'SYSTEM',
            approval: 'NOT_REQUIRED',
            leaveRequest: request._id,
          },
        ],
        { session },
      );
    }
  }
}

async function unmarkAttendance(request: RequestRow, session: ClientSession): Promise<void> {
  const today = todayBizDate();
  const linked = await Attendance.find({ leaveRequest: request._id }).session(session).lean();
  if (linked.length === 0) return;
  const rules = await settings.get('attendance');
  const holidays = await datesBetween(request.startDate, request.endDate);
  for (const day of linked) {
    if (day.checkInAt)
      await Attendance.updateOne({ _id: day._id }, { $set: { leaveRequest: null } }, { session });
    else if (day.date > today) await Attendance.deleteOne({ _id: day._id }, { session });
    else {
      const status = statusOf(null, dayKindOf(day.date, rules, holidays), rules);
      await Attendance.updateOne({ _id: day._id }, { $set: { status, leaveRequest: null } }, { session });
    }
  }
}

// ── Apply, approve, reject, cancel ──────────────────────────────────────────────────────────────

const alreadyDecided = (): AppError =>
  new AppError('ALREADY_DECIDED', 'This request was already decided or cancelled.');

/** Approves inside a transaction: re-checks the balance, uses it, marks attendance, tells the employee. */
async function approveInTx(
  request: RequestRow,
  actor: Actor,
  session: ClientSession,
  dates: readonly { date: string }[],
): Promise<void> {
  const done = await LeaveRequest.updateOne(
    { _id: request._id, status: 'PENDING' },
    { $set: { status: 'APPROVED', decidedBy: actor.id, decidedAt: new Date() } },
    { session },
  );
  if (done.modifiedCount === 0) throw alreadyDecided();
  const year = Number(request.startDate.slice(0, 4));
  await LeaveBalance.updateOne(
    { employee: request.employee, leaveType: request.leaveType, year },
    { $inc: { used: request.chargedDays } },
    { upsert: true, session },
  );
  await markAttendance(request, dates, session);
  await audit.record(
    {
      actor: actor.id,
      action: 'APPROVE',
      entity: REQUEST,
      entityId: request._id,
      after: { chargedDays: request.chargedDays },
    },
    session,
  );
}

export async function apply(input: LeaveRequestInput, actor: Actor): Promise<LeaveRequestView> {
  const employee = await selfEmployee(actor);
  const checked = await check(employee, input);
  const approvers = await approverLogins(employee);
  const id = await withTx(async (session) => {
    const [doc] = await LeaveRequest.create(
      [
        {
          employee: employee._id,
          leaveType: checked.type._id,
          startDate: input.startDate,
          endDate: input.endDate,
          startSession: input.startSession,
          endSession: input.endSession,
          chargedDays: checked.chargedDays,
          reason: input.reason || null,
          createdBy: actor.id,
        },
      ],
      { session },
    );
    if (!doc) throw new Error('leave request was not created');
    await audit.record(
      {
        actor: actor.id,
        action: 'CREATE',
        entity: REQUEST,
        entityId: doc._id,
        after: { ...input, chargedDays: checked.chargedDays },
      },
      session,
    );
    if (actor.role === 'ADMIN') {
      // Nobody approves their own; an Admin has nobody above them (as with attendance, owner 2026-12-19).
      await approveInTx(doc.toObject(), actor, session, checked.dates);
    } else if (approvers.length > 0) {
      await Notification.create(
        approvers.map((approver) => ({
          user: approver._id,
          kind: 'LEAVE_REQUESTED',
          title: `${employee.name} asks for ${checked.type.name} leave`,
          body: `${spanText(input)} · ${days(checked.chargedDays)}`,
          // Each role's own approvals page (app-flow.md §3).
          link: approver.role === 'ADMIN' ? '/hr/leave' : '/team/leave',
        })),
        { session },
      );
    }
    return doc._id;
  });
  return viewById(id);
}

async function loadForDecision(id: string, actor: Actor): Promise<RequestRow> {
  const request = await LeaveRequest.findById(id).lean();
  if (!request) throw notFound('Leave request');
  const visible = await visibleEmployeeIds(actor, 'leave');
  if (visible && !visible.some((v) => v.equals(request.employee))) throw notFound('Leave request');
  const me = await linkedEmployeeOf(actor.id);
  if (me?.equals(request.employee)) throw rule("You can't decide your own leave; Admin does.");
  if (request.status !== 'PENDING') throw alreadyDecided();
  return request;
}

export async function approve(id: string, actor: Actor): Promise<LeaveRequestView> {
  const request = await loadForDecision(id, actor);
  const employee = await Employee.findById(request.employee).lean();
  if (!employee) throw notFound('Employee');
  // The balance may have changed since they applied.
  const checked = await check(employee, { ...request, leaveTypeId: String(request.leaveType) }, request._id);
  await withTx(async (session) => {
    await approveInTx(request, actor, session, checked.dates);
    await tellEmployee(
      request.employee,
      `Your ${checked.type.name} leave was approved`,
      `${spanText(request)} · ${days(request.chargedDays)}`,
      session,
    );
  });
  return viewById(request._id);
}

export async function reject(id: string, note: string, actor: Actor): Promise<LeaveRequestView> {
  const request = await loadForDecision(id, actor);
  const type = await LeaveType.findById(request.leaveType, { name: 1 }).lean();
  await withTx(async (session) => {
    const done = await LeaveRequest.updateOne(
      { _id: request._id, status: 'PENDING' },
      { $set: { status: 'REJECTED', decidedBy: actor.id, decidedAt: new Date(), decisionNote: note } },
      { session },
    );
    if (done.modifiedCount === 0) throw alreadyDecided();
    await audit.record(
      { actor: actor.id, action: 'REJECT', entity: REQUEST, entityId: request._id, after: { note } },
      session,
    );
    await tellEmployee(
      request.employee,
      `Your ${type?.name ?? ''} leave for ${spanText(request)} was rejected`.replace('  ', ' '),
      note,
      session,
    );
  });
  return viewById(request._id);
}

/** The employee cancels while pending; after approval only Admin can, and the balance comes back (app-flow.md §6.4). */
export async function cancel(id: string, actor: Actor): Promise<LeaveRequestView> {
  const request = await LeaveRequest.findById(id).lean();
  if (!request) throw notFound('Leave request');
  const me = await linkedEmployeeOf(actor.id);
  const isAdmin = can(actor.role, 'leave.all');
  const own = me?.equals(request.employee) ?? false;
  if (!own && !isAdmin) throw notFound('Leave request');
  if (request.status === 'REJECTED' || request.status === 'CANCELLED') throw alreadyDecided();
  if (request.status === 'APPROVED' && !isAdmin) throw rule('Approved leave can only be cancelled by Admin.');
  await withTx(async (session) => {
    const done = await LeaveRequest.updateOne(
      { _id: request._id, status: request.status },
      { $set: { status: 'CANCELLED', decidedBy: actor.id, decidedAt: new Date() } },
      { session },
    );
    if (done.modifiedCount === 0) throw alreadyDecided();
    if (request.status === 'APPROVED') {
      const year = Number(request.startDate.slice(0, 4));
      await LeaveBalance.updateOne(
        { employee: request.employee, leaveType: request.leaveType, year },
        { $inc: { used: -request.chargedDays } },
        { session },
      );
      await unmarkAttendance(request, session);
      if (!own)
        await tellEmployee(
          request.employee,
          `Your leave for ${spanText(request)} was cancelled by Admin`,
          null,
          session,
        );
    }
    await audit.record(
      {
        actor: actor.id,
        action: 'UPDATE',
        entity: REQUEST,
        entityId: request._id,
        before: { status: request.status },
        after: { status: 'CANCELLED' },
      },
      session,
    );
  });
  return viewById(request._id);
}

// ── Lists and calendar ──────────────────────────────────────────────────────────────────────────

export async function list(
  q: LeaveListQuery,
  actor: Actor,
): Promise<{ rows: LeaveRequestView[]; total: number; page: number; limit: number }> {
  let ids = await visibleEmployeeIds(actor, 'leave');
  if (q.mine) {
    const me = await linkedEmployeeOf(actor.id);
    ids = me ? [me] : [];
  }
  if (q.employeeId) {
    const wanted = new mongoose.Types.ObjectId(q.employeeId);
    ids = ids && !ids.some((v) => v.equals(wanted)) ? [] : [wanted];
  }
  const filter: Record<string, unknown> = {};
  if (ids) filter.employee = { $in: ids };
  if (q.status) filter.status = q.status;
  if (q.from) filter.endDate = { $gte: q.from };
  if (q.to) filter.startDate = { $lte: q.to };
  const win = pageWindow(q);
  const [rows, total] = await Promise.all([
    LeaveRequest.find(filter).sort({ startDate: -1, createdAt: -1 }).skip(win.skip).limit(win.limit).lean(),
    LeaveRequest.countDocuments(filter),
  ]);
  return { rows: await viewsOf(rows), total, page: win.page, limit: win.limit };
}

/** Pending and approved leave overlapping a month (FR-B5-04): Admin everyone, a Manager the team. */
export async function calendar(month: string, actor: Actor): Promise<LeaveRequestView[]> {
  const ids = await visibleEmployeeIds(actor, 'leave');
  const rows = await LeaveRequest.find({
    ...(ids ? { employee: { $in: ids } } : {}),
    status: { $in: ['PENDING', 'APPROVED'] },
    startDate: { $lte: `${month}-31` },
    endDate: { $gte: `${month}-01` },
  })
    .sort({ startDate: 1 })
    .lean();
  return viewsOf(rows);
}

// ── Year rollover (architecture.md §6, 1 Jan 00:10) ─────────────────────────────────────────────

/**
 * Carries the unused part of last year into `year` for types that carry forward (owner,
 * 2026-12-19: Earned only by default), capped by `maxAccrual`. Sets, never adds, so it can rerun.
 */
export async function yearRollover(year: number): Promise<{ carried: number }> {
  const types = await LeaveType.find({ carryForwardPct: { $gt: 0 } }).lean();
  const employees = await Employee.find({
    isActive: true,
    joinDate: { $lt: `${String(year)}-01-01` },
  }).lean();
  let carried = 0;
  for (const type of types) {
    for (const employee of employees) {
      const prev = await balanceOf(employee, type, year - 1);
      const left = Math.max(0, prev.accrued + prev.carriedIn - prev.used);
      let carry = floorHalf((left * type.carryForwardPct) / 100);
      if (type.maxAccrual !== null) carry = Math.min(carry, type.maxAccrual);
      await LeaveBalance.updateOne(
        { employee: employee._id, leaveType: type._id, year },
        { $set: { carriedIn: carry } },
        { upsert: true },
      );
      if (carry > 0) carried += 1;
    }
  }
  return { carried };
}
