/**
 * Employees (schema.md §10, trd.md §6.4 HR). Built in M4 so assets can be assigned (owner's choice
 * 2026-12-17): Admin adds, edits and deactivates. M5 adds team reads, user links, attendance and leave.
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import type { EmployeeInput, EmployeeListQuery, EmployeeView, UpdateEmployeeInput } from '@shared/schemas/employees';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { pageWindow } from '../../lib/pagination';
import { nextCode } from '../../lib/sequence';
import type { Actor } from '../../middlewares/authenticate';
import { Asset } from '../assets/asset.model';
import * as audit from '../audit/audit.service';
import { searchFilter } from '../customers/customers.service';
import { Employee, type EmployeeDoc } from './employee.model';
import { visibleEmployeeIds } from './team';

const ENTITY = 'Employee';
type Row = EmployeeDoc & { _id: Types.ObjectId };
const fieldError = (path: string, message: string): AppError => new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path, message }]);

async function views(rows: readonly Row[], withAssets: boolean): Promise<EmployeeView[]> {
  const managerIds = rows.flatMap((r) => (r.manager ? [r.manager] : []));
  const [managers, assets] = await Promise.all([
    Employee.find({ _id: { $in: managerIds } }, { code: 1, name: 1 }).lean(),
    withAssets ? Asset.find({ holder: { $in: rows.map((r) => r._id) } }, { tagNo: 1, name: 1, holder: 1 }).sort({ tagNo: 1 }).lean() : Promise.resolve([]),
  ]);
  const managerById = new Map(managers.map((m) => [String(m._id), { id: String(m._id), code: m.code, name: m.name }]));
  return rows.map((e) => ({
    id: String(e._id),
    code: e.code,
    name: e.name,
    phone: e.phone,
    email: e.email,
    designation: e.designation,
    workUnit: e.workUnit,
    manager: e.manager ? (managerById.get(String(e.manager)) ?? null) : null,
    employmentType: e.employmentType,
    gender: e.gender,
    joinDate: e.joinDate,
    exitDate: e.exitDate,
    isActive: e.isActive,
    selfCheckInAllowed: e.selfCheckInAllowed,
    deviceUserId: e.deviceUserId,
    assets: assets.filter((a) => String(a.holder) === String(e._id)).map((a) => ({ id: String(a._id), tagNo: a.tagNo, name: a.name })),
    createdAt: e.createdAt.toISOString(),
  }));
}

/** Admin: everyone. A Manager reads their team and themself (M5); never the assets they hold (SC-4). */
export async function list(q: EmployeeListQuery, actor: Actor): Promise<{ rows: EmployeeView[]; total: number }> {
  const filter: Record<string, unknown> = {};
  const visible = await visibleEmployeeIds(actor);
  if (visible) filter._id = { $in: visible };
  if (q.active) filter.isActive = q.active === 'true';
  if (q.workUnit) filter.workUnit = q.workUnit;
  if (q.q) Object.assign(filter, searchFilter(q.q));
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([Employee.find(filter).sort({ nameLower: 1 }).skip(skip).limit(limit).lean(), Employee.countDocuments(filter)]);
  return { rows: await views(rows, false), total };
}

export async function getById(id: string, actor: Actor | null = null): Promise<EmployeeView> {
  const row = await Employee.findById(id).lean();
  if (!row) throw notFound('Employee');
  const visible = actor ? await visibleEmployeeIds(actor) : null;
  if (visible && !visible.some((v) => String(v) === String(row._id))) throw notFound('Employee');
  const [view] = await views([row], visible === null);
  if (!view) throw notFound('Employee');
  return view;
}

/** The manager must be another, active employee; a chain may not loop back to this one. */
async function checkManager(managerId: string | null | undefined, self: Types.ObjectId | null, session: ClientSession): Promise<void> {
  if (!managerId) return;
  if (self && managerId === String(self)) throw fieldError('managerId', 'An employee can’t be their own manager');
  let cursor: Types.ObjectId | null = new mongoose.Types.ObjectId(managerId);
  const first = await Employee.findById(cursor, { isActive: 1 }).session(session).lean();
  if (!first?.isActive) throw fieldError('managerId', 'Pick an active employee as manager');
  for (let hops = 0; cursor && hops < 50; hops += 1) {
    if (self && String(cursor) === String(self)) throw fieldError('managerId', 'That would make a loop of managers');
    const next: { manager: Types.ObjectId | null } | null = await Employee.findById(cursor, { manager: 1 }).session(session).lean();
    cursor = next?.manager ?? null;
  }
}

const duplicateDevice = (err: unknown): boolean =>
  err instanceof mongoose.mongo.MongoServerError && err.code === 11000 && JSON.stringify(err.keyPattern).includes('deviceUserId');

export async function create(input: EmployeeInput, actor: Actor): Promise<EmployeeView> {
  try {
    const id = await withTx(async (session) => {
      await checkManager(input.managerId, null, session);
      const code = await nextCode('EMP', session);
      const [doc] = await Employee.create(
        [
          {
            code,
            name: input.name,
            nameLower: input.name.toLowerCase(),
            phone: input.phone,
            email: input.email ?? null,
            designation: input.designation,
            workUnit: input.workUnit,
            manager: input.managerId ?? null,
            employmentType: input.employmentType,
            gender: input.gender,
            joinDate: input.joinDate,
            exitDate: input.exitDate ?? null,
            selfCheckInAllowed: input.selfCheckInAllowed ?? true,
            deviceUserId: input.deviceUserId ?? null,
            createdBy: actor.id,
          },
        ],
        { session },
      );
      if (!doc) throw new Error('employee was not created');
      await audit.record({ actor: actor.id, action: 'CREATE', entity: ENTITY, entityId: doc._id, after: { code, name: doc.name } }, session);
      return doc._id;
    });
    return await getById(String(id));
  } catch (err) {
    if (duplicateDevice(err)) throw new AppError('DUPLICATE', 'Another employee has this machine PIN.', [{ path: 'deviceUserId', message: 'Already used' }]);
    throw err;
  }
}

/** Deactivating someone who still holds assets is allowed; the page warns first (app-flow.md §5.3). */
export async function update(id: string, input: UpdateEmployeeInput, actor: Actor): Promise<EmployeeView> {
  try {
    await withTx(async (session) => {
      const e = await Employee.findById(id).session(session);
      if (!e) throw notFound('Employee');
      if (input.managerId !== undefined) await checkManager(input.managerId, e._id, session);
      const join = input.joinDate ?? e.joinDate;
      const exit = input.exitDate === undefined ? e.exitDate : input.exitDate;
      if (exit && exit < join) throw fieldError('exitDate', 'The exit date is before the join date');
      const before = { name: e.name, designation: e.designation, workUnit: e.workUnit, isActive: e.isActive };
      const { name, managerId, ...rest } = input;
      e.set({
        ...rest,
        ...(name !== undefined ? { name, nameLower: name.toLowerCase() } : {}),
        ...(managerId !== undefined ? { manager: managerId } : {}),
      });
      await e.save({ session });
      await audit.record({ actor: actor.id, action: 'UPDATE', entity: ENTITY, entityId: e._id, before, after: input }, session);
    });
    return await getById(id);
  } catch (err) {
    if (duplicateDevice(err)) throw new AppError('DUPLICATE', 'Another employee has this machine PIN.', [{ path: 'deviceUserId', message: 'Already used' }]);
    throw err;
  }
}
