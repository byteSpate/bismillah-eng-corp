/**
 * Attendance (prd.md FR-B4, app-flow.md §6, trd.md §6.4 HR). Self check-in/out records server time;
 * a Manager approves their team's days (never their own), Admin corrects any day with a reason, and
 * the nightly close-day job fills the days nobody punched.
 */
import mongoose, { type Types } from 'mongoose';
import { formatBizDate, todayBizDate, toBizDate } from '@shared/dates';
import type {
  ApproveBulkInput,
  AttendanceApproval,
  AttendanceListQuery,
  AttendanceStatus,
  AttendanceView,
  CorrectAttendanceInput,
  CreateAttendanceInput,
  DayKind,
  TodayView,
} from '@shared/schemas/attendance';
import type { AttendanceSetting } from '@shared/schemas/settings';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { pageWindow } from '../../lib/pagination';
import type { Actor } from '../../middlewares/authenticate';
import * as audit from '../audit/audit.service';
import { Employee, type EmployeeDoc } from '../employees/employee.model';
import { linkedEmployeeOf, visibleEmployeeIds } from '../employees/team';
import { Holiday } from '../holidays/holiday.model';
import { datesBetween } from '../holidays/holidays.service';
import { Notification } from '../notifications/notification.model';
import * as settings from '../settings/settings.service';
import { User } from '../users/user.model';
import { Attendance, AttendancePunch, type AttendanceDoc } from './attendance.model';
import { dayKindOf, lateMinutesOf, statusOf, workedMinutesOf } from './day-rules';

const ENTITY = 'Attendance';
type Id = Types.ObjectId;
type DayRow = AttendanceDoc & { _id: Id };
type EmployeeRow = EmployeeDoc & { _id: Id };
interface EmployeeRef {
  id: string;
  code: string;
  name: string;
  designation: string;
}

const refOf = (e: Pick<EmployeeRow, '_id' | 'code' | 'name' | 'designation'>): EmployeeRef => ({
  id: String(e._id),
  code: e.code,
  name: e.name,
  designation: e.designation,
});
const isDuplicateKey = (err: unknown): boolean => err instanceof mongoose.mongo.MongoServerError && err.code === 11000;
const rule = (message: string, path?: string): AppError =>
  new AppError('BUSINESS_RULE', message, path ? [{ path, message }] : undefined);
const invalid = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', message, [{ path, message }]);

function view(day: DayRow | null, employee: EmployeeRef, date: string, kind: DayKind): AttendanceView {
  return {
    id: day ? String(day._id) : null,
    employee,
    date,
    dayKind: kind,
    status: day?.status ?? null,
    source: day?.source ?? null,
    approval: day?.approval ?? 'NOT_REQUIRED',
    approvalNote: day?.approvalNote ?? null,
    checkInAt: day?.checkInAt?.toISOString() ?? null,
    checkOutAt: day?.checkOutAt?.toISOString() ?? null,
    lateMinutes: day?.lateMinutes ?? 0,
    workedMinutes: day?.workedMinutes ?? null,
    missingCheckOut: day?.missingCheckOut ?? false,
    corrections: (day?.corrections ?? []).map((c) => ({ by: String(c.by), at: c.at.toISOString(), reason: c.reason })),
  };
}

async function refsOf(ids: readonly Id[]): Promise<Map<string, EmployeeRef>> {
  const rows = await Employee.find({ _id: { $in: ids } }, { code: 1, name: 1, designation: 1 }).lean();
  return new Map(rows.map((e) => [String(e._id), refOf(e)]));
}

async function viewsOf(days: readonly DayRow[], rules: AttendanceSetting): Promise<AttendanceView[]> {
  if (days.length === 0) return [];
  const dates = days.map((d) => d.date).sort();
  const holidays = await datesBetween(dates[0] ?? '', dates[dates.length - 1] ?? '');
  const refs = await refsOf(days.map((d) => d.employee));
  return days.map((d) => {
    const ref = refs.get(String(d.employee)) ?? { id: String(d.employee), code: '', name: 'Unknown', designation: '' };
    return view(d, ref, d.date, dayKindOf(d.date, rules, holidays));
  });
}

async function viewById(id: Id | string): Promise<AttendanceView> {
  const day = await Attendance.findById(id).lean();
  if (!day) throw notFound('Attendance day');
  const [one] = await viewsOf([day], await settings.get('attendance'));
  if (!one) throw notFound('Attendance day');
  return one;
}

/** An employee who is on the books that day (joined, not yet left). */
export const employedOn = (date: string) => ({ joinDate: { $lte: date }, $or: [{ exitDate: null }, { exitDate: { $gte: date } }] });

// ── Self: today, check-in, check-out ────────────────────────────────────────────────────────────

interface SelfContext {
  employee: EmployeeRow | null;
  date: string;
  kind: DayKind;
  holidayName: string | null;
  rules: AttendanceSetting;
}

async function selfContext(actor: Actor, now: Date): Promise<SelfContext> {
  const date = todayBizDate(now);
  const [rules, holiday, linked] = await Promise.all([settings.get('attendance'), Holiday.findOne({ date }).lean(), linkedEmployeeOf(actor.id)]);
  const employee = linked ? await Employee.findById(linked).lean() : null;
  const kind = dayKindOf(date, rules, new Set(holiday ? [date] : []));
  return { employee, date, kind, holidayName: holiday?.name ?? null, rules };
}

export async function today(actor: Actor, now: Date = new Date()): Promise<TodayView> {
  const ctx = await selfContext(actor, now);
  const { employee } = ctx;
  if (!employee) {
    return { linked: false, date: ctx.date, dayKind: ctx.kind, holidayName: ctx.holidayName, selfCheckInAllowed: false, day: null, canCheckIn: false, canCheckOut: false };
  }
  const day = await Attendance.findOne({ employee: employee._id, date: ctx.date }).lean();
  const allowed = employee.isActive && employee.selfCheckInAllowed;
  return {
    linked: true,
    date: ctx.date,
    dayKind: ctx.kind,
    holidayName: ctx.holidayName,
    selfCheckInAllowed: allowed,
    day: day ? view(day, refOf(employee), ctx.date, ctx.kind) : null,
    canCheckIn: allowed && !day?.checkInAt,
    canCheckOut: allowed && Boolean(day?.checkInAt) && !day?.checkOutAt,
  };
}

function selfEmployee(ctx: SelfContext): EmployeeRow {
  const { employee } = ctx;
  if (!employee) throw rule("Your login isn't linked to an employee yet; ask Admin.");
  if (!employee.isActive) throw rule('Your employee record is inactive; ask Admin.');
  if (!employee.selfCheckInAllowed) throw rule('Your attendance is recorded by the office machine or Admin.');
  return employee;
}

/** Server time is the check-in time (app-flow.md §6.1). A second tap changes nothing (owner, 2026-12-19). */
export async function checkIn(actor: Actor, ip: string | null, now: Date = new Date()): Promise<TodayView> {
  const ctx = await selfContext(actor, now);
  const employee = selfEmployee(ctx);
  const existing = await Attendance.findOne({ employee: employee._id, date: ctx.date }, { checkInAt: 1 }).lean();
  if (existing?.checkInAt) return today(actor, now);
  // Nobody approves their own day: an Admin's own check-in needs no approval (owner, 2026-12-19).
  const approval: AttendanceApproval = ctx.rules.requireSelfApproval && actor.role !== 'ADMIN' ? 'PENDING' : 'NOT_REQUIRED';
  try {
    await withTx(async (session) => {
      await AttendancePunch.create([{ employee: employee._id, at: now, kind: 'IN', source: 'SELF', ip }], { session });
      await Attendance.updateOne(
        { employee: employee._id, date: ctx.date, checkInAt: null },
        {
          $set: {
            checkInAt: now,
            status: statusOf(now, ctx.kind, ctx.rules),
            lateMinutes: lateMinutesOf(now, ctx.kind, ctx.rules),
            source: 'SELF',
            approval,
            approvedBy: null,
            approvedAt: null,
            approvalNote: null,
            checkInIp: ip,
          },
        },
        { upsert: true, session },
      );
    });
  } catch (err) {
    // Two taps at once: the other one saved the day.
    if (!isDuplicateKey(err)) throw err;
  }
  return today(actor, now);
}

export async function checkOut(actor: Actor, ip: string | null, now: Date = new Date()): Promise<TodayView> {
  const ctx = await selfContext(actor, now);
  const employee = selfEmployee(ctx);
  const day = await Attendance.findOne({ employee: employee._id, date: ctx.date }).lean();
  if (!day?.checkInAt) throw rule('Check in first.');
  if (day.checkOutAt) return today(actor, now);
  try {
    await withTx(async (session) => {
      await AttendancePunch.create([{ employee: employee._id, at: now, kind: 'OUT', source: 'SELF', ip }], { session });
      await Attendance.updateOne(
        { _id: day._id, checkOutAt: null },
        { $set: { checkOutAt: now, workedMinutes: workedMinutesOf(day.checkInAt, now), missingCheckOut: false, checkOutIp: ip } },
        { session },
      );
    });
  } catch (err) {
    if (!isDuplicateKey(err)) throw err;
  }
  return today(actor, now);
}

// ── Lists ───────────────────────────────────────────────────────────────────────────────────────

function scopeIds(visible: Id[] | null, employeeId: string | undefined): Id[] | null {
  if (!employeeId) return visible;
  const wanted = new mongoose.Types.ObjectId(employeeId);
  if (visible && !visible.some((v) => v.equals(wanted))) return [];
  return [wanted];
}

/** The daily list: every visible employee on the books that day, with their day or none (FR-B4-05). */
async function dailyList(date: string, q: AttendanceListQuery, ids: Id[] | null): Promise<{ rows: AttendanceView[]; total: number }> {
  const [rules, holidays] = await Promise.all([settings.get('attendance'), datesBetween(date, date)]);
  const kind = dayKindOf(date, rules, holidays);
  const employees = await Employee.find({ isActive: true, ...employedOn(date), ...(ids ? { _id: { $in: ids } } : {}) }, { code: 1, name: 1, designation: 1 })
    .sort({ nameLower: 1 })
    .lean();
  const days = await Attendance.find({ date, employee: { $in: employees.map((e) => e._id) } }).lean();
  const byEmployee = new Map(days.map((d) => [String(d.employee), d]));
  const rows = employees
    .map((e) => view(byEmployee.get(String(e._id)) ?? null, refOf(e), date, kind))
    .filter((r) => (!q.status || r.status === q.status) && (!q.approval || (r.id !== null && r.approval === q.approval)) && (!q.missingCheckOut || r.missingCheckOut));
  return { rows, total: rows.length };
}

export async function list(q: AttendanceListQuery, actor: Actor): Promise<{ rows: AttendanceView[]; total: number; page: number; limit: number }> {
  const ids = scopeIds(await visibleEmployeeIds(actor), q.employeeId);
  if (q.date) {
    const daily = await dailyList(q.date, q, ids);
    return { ...daily, page: 1, limit: Math.max(daily.total, 1) };
  }
  const filter: Record<string, unknown> = {};
  if (ids) filter.employee = { $in: ids };
  if (q.from || q.to) filter.date = { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) };
  if (q.status) filter.status = q.status;
  if (q.approval) filter.approval = q.approval;
  if (q.missingCheckOut) filter.missingCheckOut = true;
  const win = pageWindow(q);
  const [days, total] = await Promise.all([
    Attendance.find(filter).sort({ date: -1, employee: 1 }).skip(win.skip).limit(win.limit).lean(),
    Attendance.countDocuments(filter),
  ]);
  return { rows: await viewsOf(days, await settings.get('attendance')), total, page: win.page, limit: win.limit };
}

// ── Approvals (Manager: team, never self · Admin: everyone) ─────────────────────────────────────

async function assertCanDecide(days: readonly DayRow[], actor: Actor): Promise<void> {
  const visible = await visibleEmployeeIds(actor);
  const me = await linkedEmployeeOf(actor.id);
  for (const day of days) {
    if (visible && !visible.some((v) => v.equals(day.employee))) throw notFound('Attendance day');
    if (me?.equals(day.employee)) throw rule("You can't approve your own attendance; Admin does.");
  }
}

const alreadyDecided = (): AppError => new AppError('ALREADY_DECIDED', 'This day was already approved or rejected.');

async function loadDay(id: string): Promise<DayRow> {
  const day = await Attendance.findById(id).lean();
  if (!day) throw notFound('Attendance day');
  return day;
}

export async function approve(id: string, actor: Actor): Promise<AttendanceView> {
  const day = await loadDay(id);
  await assertCanDecide([day], actor);
  if (day.approval !== 'PENDING') throw alreadyDecided();
  await withTx(async (session) => {
    const done = await Attendance.updateOne(
      { _id: day._id, approval: 'PENDING' },
      { $set: { approval: 'APPROVED', approvedBy: actor.id, approvedAt: new Date() } },
      { session },
    );
    if (done.modifiedCount === 0) throw alreadyDecided();
    await audit.record({ actor: actor.id, action: 'APPROVE', entity: ENTITY, entityId: day._id, after: { date: day.date } }, session);
  });
  return viewById(day._id);
}

/** A rejected self check-in counts as Absent; the times stay for the record (owner, 2026-12-19). */
export async function reject(id: string, note: string, actor: Actor): Promise<AttendanceView> {
  const day = await loadDay(id);
  await assertCanDecide([day], actor);
  if (day.approval !== 'PENDING') throw alreadyDecided();
  const login = await User.findOne({ employee: day.employee, isActive: true }, { _id: 1 }).lean();
  await withTx(async (session) => {
    const done = await Attendance.updateOne(
      { _id: day._id, approval: 'PENDING' },
      { $set: { approval: 'REJECTED', status: 'ABSENT', lateMinutes: 0, approvedBy: actor.id, approvedAt: new Date(), approvalNote: note } },
      { session },
    );
    if (done.modifiedCount === 0) throw alreadyDecided();
    await audit.record({ actor: actor.id, action: 'REJECT', entity: ENTITY, entityId: day._id, after: { date: day.date, note } }, session);
    // app-flow.md §6.1: the employee is told on rejection (attendance only, never payroll).
    if (login) {
      await Notification.create(
        [{ user: login._id, kind: 'ATTENDANCE_REJECTED', title: `Your check-in on ${formatBizDate(day.date)} was rejected`, body: note, link: '/me/attendance' }],
        { session },
      );
    }
  });
  return viewById(day._id);
}

export async function approveBulk(input: ApproveBulkInput, actor: Actor): Promise<{ approved: number; skipped: number }> {
  const ids = [...new Set(input.ids)];
  const days = await Attendance.find({ _id: { $in: ids } }).lean();
  if (days.length !== ids.length) throw notFound('Attendance day');
  await assertCanDecide(days, actor);
  const pending = days.filter((d) => d.approval === 'PENDING');
  const approved = await withTx(async (session) => {
    const done = await Attendance.updateMany(
      { _id: { $in: pending.map((d) => d._id) }, approval: 'PENDING' },
      { $set: { approval: 'APPROVED', approvedBy: actor.id, approvedAt: new Date() } },
      { session },
    );
    for (const d of pending) {
      await audit.record({ actor: actor.id, action: 'APPROVE', entity: ENTITY, entityId: d._id, after: { date: d.date, bulk: true } }, session);
    }
    return done.modifiedCount;
  });
  return { approved, skipped: ids.length - approved };
}

// ── Admin: enter and correct (FR-B4-04, reason always saved) ────────────────────────────────────

interface Times {
  checkInAt: Date | null;
  checkOutAt: Date | null;
}

function checkTimes(date: string, t: Times, now: Date): void {
  if (t.checkInAt && toBizDate(t.checkInAt) !== date) throw invalid('checkInAt', `The check-in must be on ${formatBizDate(date)}.`);
  if (t.checkInAt && t.checkInAt > now) throw invalid('checkInAt', 'The check-in is in the future.');
  if (t.checkOutAt && !t.checkInAt) throw invalid('checkOutAt', 'A check-out needs a check-in.');
  if (t.checkOutAt && t.checkInAt && t.checkOutAt < t.checkInAt) throw invalid('checkOutAt', 'The check-out is before the check-in.');
  if (t.checkOutAt && t.checkInAt && t.checkOutAt.getTime() - t.checkInAt.getTime() > 24 * 3_600_000) {
    throw invalid('checkOutAt', 'The check-out is more than a day after the check-in.');
  }
  if (t.checkOutAt && t.checkOutAt > now) throw invalid('checkOutAt', 'The check-out is in the future.');
}

/** Times and status as Admin set them; Late minutes and worked time follow the times. */
function derive(date: string, t: Times, status: AttendanceStatus | undefined, kind: DayKind, rules: AttendanceSetting, now: Date) {
  const finalStatus = status ?? statusOf(t.checkInAt, kind, rules);
  return {
    ...t,
    status: finalStatus,
    lateMinutes: finalStatus === 'LATE' && t.checkInAt ? lateMinutesOf(t.checkInAt, kind, rules) : 0,
    workedMinutes: workedMinutesOf(t.checkInAt, t.checkOutAt),
    missingCheckOut: Boolean(t.checkInAt) && !t.checkOutAt && date < todayBizDate(now),
  };
}

const timeOf = (v: string | null | undefined, current: Date | null): Date | null => (v === undefined ? current : v === null ? null : new Date(v));
const snapshot = (d: { checkInAt: Date | null; checkOutAt: Date | null; status: AttendanceStatus }) => ({
  checkInAt: d.checkInAt?.toISOString() ?? null,
  checkOutAt: d.checkOutAt?.toISOString() ?? null,
  status: d.status,
});

export async function correct(id: string, input: CorrectAttendanceInput, actor: Actor, now: Date = new Date()): Promise<AttendanceView> {
  const day = await loadDay(id);
  const [rules, holidays] = await Promise.all([settings.get('attendance'), datesBetween(day.date, day.date)]);
  const times = { checkInAt: timeOf(input.checkInAt, day.checkInAt), checkOutAt: timeOf(input.checkOutAt, day.checkOutAt) };
  checkTimes(day.date, times, now);
  const next = derive(day.date, times, input.status, dayKindOf(day.date, rules, holidays), rules, now);
  // Admin's correction settles a pending or rejected day.
  const settles = day.approval === 'PENDING' || day.approval === 'REJECTED';
  await withTx(async (session) => {
    const before = snapshot(day);
    const after = snapshot(next);
    await Attendance.updateOne(
      { _id: day._id },
      {
        $set: { ...next, ...(settles ? { approval: 'APPROVED', approvedBy: actor.id, approvedAt: now } : {}) },
        $push: { corrections: { by: actor.id, at: now, before, after, reason: input.reason } },
      },
      { session },
    );
    await audit.record({ actor: actor.id, action: 'CORRECT', entity: ENTITY, entityId: day._id, before, after: { ...after, reason: input.reason } }, session);
  });
  return viewById(day._id);
}

export async function create(input: CreateAttendanceInput, actor: Actor, now: Date = new Date()): Promise<AttendanceView> {
  const employee = await Employee.findById(input.employeeId).lean();
  if (!employee) throw invalid('employeeId', 'Pick an employee.');
  if (input.date > todayBizDate(now)) throw invalid('date', 'The date is in the future.');
  if (input.date < employee.joinDate || (employee.exitDate && input.date > employee.exitDate)) {
    throw invalid('date', `${employee.name} wasn't employed on ${formatBizDate(input.date)}.`);
  }
  const [rules, holidays] = await Promise.all([settings.get('attendance'), datesBetween(input.date, input.date)]);
  const times = { checkInAt: timeOf(input.checkInAt, null), checkOutAt: timeOf(input.checkOutAt, null) };
  checkTimes(input.date, times, now);
  const next = derive(input.date, times, input.status, dayKindOf(input.date, rules, holidays), rules, now);
  try {
    const id = await withTx(async (session) => {
      const [doc] = await Attendance.create(
        [
          {
            employee: employee._id,
            date: input.date,
            ...next,
            source: 'ADMIN',
            approval: 'NOT_REQUIRED',
            corrections: [{ by: actor.id, at: now, before: {}, after: snapshot(next), reason: input.reason }],
          },
        ],
        { session },
      );
      if (!doc) throw new Error('attendance day was not created');
      await audit.record({ actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: doc._id, after: { date: input.date, ...snapshot(next), reason: input.reason } }, session);
      return doc._id;
    });
    return await viewById(id);
  } catch (err) {
    if (isDuplicateKey(err)) throw new AppError('DUPLICATE', 'This day already has a record; edit it instead.', [{ path: 'date', message: 'Already recorded' }]);
    throw err;
  }
}

// ── Nightly close-day (architecture.md §6) ──────────────────────────────────────────────────────

/**
 * For every active employee on the books that day (owner, 2026-12-19: everyone, self check-in or
 * not): a day with no record becomes Absent on a workday, or Weekend / Holiday; a check-in with no
 * check-out is flagged. Running it twice changes nothing.
 */
export async function closeDay(date: string): Promise<{ created: number; flagged: number }> {
  const [rules, holidays] = await Promise.all([settings.get('attendance'), datesBetween(date, date)]);
  const kind = dayKindOf(date, rules, holidays);
  const status = statusOf(null, kind, rules);
  const employees = await Employee.find({ isActive: true, ...employedOn(date) }, { _id: 1 }).lean();
  let created = 0;
  for (const e of employees) {
    const res = await Attendance.updateOne(
      { employee: e._id, date },
      { $setOnInsert: { status, source: 'SYSTEM', approval: 'NOT_REQUIRED' } },
      { upsert: true },
    );
    created += res.upsertedCount;
  }
  const flagged = await Attendance.updateMany(
    { date, checkInAt: { $ne: null }, checkOutAt: null, missingCheckOut: false },
    { $set: { missingCheckOut: true } },
  );
  return { created, flagged: flagged.modifiedCount };
}
