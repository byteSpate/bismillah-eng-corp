import mongoose, { type ClientSession, type Types } from 'mongoose';
import type { CreateUserInput, UpdateUserInput, UserListQuery, UserView, UserWithTempPassword } from '@shared/schemas/users';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import * as audit from '../audit/audit.service';
import { hashPassword, temporaryPassword } from '../auth/password';
import { revokeAllForUser } from '../auth/tokens';
import { Employee } from '../employees/employee.model';
import { User, type UserDoc } from './user.model';

type UserRow = Pick<
  UserDoc,
  'name' | 'phone' | 'email' | 'role' | 'isActive' | 'mustChangePassword' | 'lockedUntil' | 'lastLoginAt' | 'createdAt' | 'employee'
> & { _id: Types.ObjectId };
type EmployeeRef = { id: string; code: string; name: string };

async function employeesOf(rows: readonly UserRow[]): Promise<Map<string, EmployeeRef>> {
  const ids = rows.flatMap((r) => (r.employee ? [r.employee] : []));
  if (ids.length === 0) return new Map();
  const found = await Employee.find({ _id: { $in: ids } }, { code: 1, name: 1 }).lean();
  return new Map(found.map((e) => [String(e._id), { id: String(e._id), code: e.code, name: e.name }]));
}
async function views(rows: readonly UserRow[]): Promise<UserView[]> {
  const byId = await employeesOf(rows);
  return rows.map((r) => toView(r, r.employee ? (byId.get(String(r.employee)) ?? null) : null));
}

export function toView(u: UserRow, employee: EmployeeRef | null): UserView {
  return {
    id: String(u._id),
    name: u.name,
    phone: u.phone,
    email: u.email,
    role: u.role,
    isActive: u.isActive,
    mustChangePassword: u.mustChangePassword,
    lockedUntil: u.lockedUntil && u.lockedUntil > new Date() ? u.lockedUntil.toISOString() : null,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    employee,
    createdAt: u.createdAt.toISOString(),
  };
}

const VIEW_FIELDS = {
  name: 1,
  phone: 1,
  email: 1,
  role: 1,
  isActive: 1,
  mustChangePassword: 1,
  lockedUntil: 1,
  lastLoginAt: 1,
  employee: 1,
  createdAt: 1,
} as const;

export async function list(q: UserListQuery): Promise<{ rows: UserView[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (q.role) filter.role = q.role;
  if (q.active) filter.isActive = q.active === 'true';
  if (q.q) {
    const rx = new RegExp(escapeRegex(q.q), 'i');
    filter.$or = [{ name: rx }, { phone: rx }, { email: rx }];
  }
  const { skip, limit } = pageWindow(q);
  const [rows, total] = await Promise.all([
    User.find(filter, VIEW_FIELDS).sort({ name: 1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  return { rows: await views(rows), total };
}

export async function getById(id: string): Promise<UserView> {
  const user = await User.findById(id, VIEW_FIELDS).lean();
  if (!user) throw notFound('User');
  const [view] = await views([user]);
  if (!view) throw notFound('User');
  return view;
}

async function assertUnique(phone: string, email: string | undefined): Promise<void> {
  const clash = await User.findOne({ $or: [{ phone }, ...(email ? [{ email }] : [])] }, { phone: 1, email: 1 }).lean();
  if (!clash) return;
  const path = clash.phone === phone ? 'phone' : 'email';
  throw new AppError('DUPLICATE', 'A user with these details already exists.', [
    { path, message: `Another user already has this ${path}` },
  ]);
}

const employeeError = (message: string): AppError => new AppError('VALIDATION_FAILED', 'Some fields need attention.', [{ path: 'employeeId', message }]);
const linkTaken = (): AppError =>
  new AppError('DUPLICATE', 'That employee already has a login.', [{ path: 'employeeId', message: 'Another user is linked to this employee' }]);
const isLinkClash = (err: unknown): boolean =>
  err instanceof mongoose.mongo.MongoServerError && err.code === 11000 && JSON.stringify(err.keyPattern).includes('employee');

/** One login per employee (schema.md users.employee unique); the employee must exist and be active. */
async function checkLink(employeeId: string, userId: Types.ObjectId | null, session: ClientSession): Promise<Types.ObjectId> {
  const employee = await Employee.findById(employeeId, { isActive: 1 }).session(session).lean();
  if (!employee?.isActive) throw employeeError('Pick an active employee');
  const other = await User.findOne({ employee: employee._id, ...(userId ? { _id: { $ne: userId } } : {}) }, { _id: 1 }).session(session).lean();
  if (other) throw linkTaken();
  return employee._id;
}

export async function create(input: CreateUserInput, actorId: string): Promise<UserWithTempPassword> {
  await assertUnique(input.phone, input.email);
  const temp = temporaryPassword();
  const passwordHash = await hashPassword(temp);
  const { employeeId, ...fields } = input;
  const user = await withTx(async (session) => {
    const employee = employeeId ? await checkLink(employeeId, null, session) : null;
    const [created] = await User.create(
      [{ ...fields, email: fields.email ?? null, employee, passwordHash, mustChangePassword: true, createdBy: actorId }],
      { session },
    ).catch((err: unknown) => {
      throw isLinkClash(err) ? linkTaken() : err;
    });
    if (!created) throw new Error('user was not created');
    await audit.record(
      { actor: actorId, action: 'CREATE', entity: 'User', entityId: created._id, after: { role: created.role, employee: employeeId ?? null } },
      session,
    );
    return created;
  });
  return { user: await getById(String(user._id)), temporaryPassword: temp };
}

export async function update(id: string, input: UpdateUserInput, actorId: string): Promise<UserView> {
  if (id === actorId && (input.role !== undefined || input.isActive === false)) {
    throw new AppError('BUSINESS_RULE', "You can't change your own role or disable your own account.");
  }
  await withTx(async (session) => {
    const user = await User.findById(id).session(session);
    if (!user) throw notFound('User');
    const before = { name: user.name, role: user.role, isActive: user.isActive, employee: user.employee ? String(user.employee) : null };
    const endsSessions =
      (input.role !== undefined && input.role !== user.role) ||
      (input.isActive !== undefined && input.isActive !== user.isActive);
    if (input.name !== undefined) user.name = input.name;
    if (input.role !== undefined) user.role = input.role;
    if (input.isActive !== undefined) user.isActive = input.isActive;
    if (input.employeeId !== undefined) user.employee = input.employeeId ? await checkLink(input.employeeId, user._id, session) : null;
    if (endsSessions) {
      user.tokenVersion += 1;
      await revokeAllForUser(user._id, session);
    }
    await user.save({ session }).catch((err: unknown) => {
      throw isLinkClash(err) ? linkTaken() : err;
    });
    await audit.record(
      { actor: actorId, action: 'UPDATE', entity: 'User', entityId: user._id, before, after: input },
      session,
    );
  });
  return getById(id);
}

/** One-time temporary password; the user must change it at next login. Also unlocks the account. */
export async function resetPassword(id: string, actorId: string): Promise<UserWithTempPassword> {
  const temp = temporaryPassword();
  const passwordHash = await hashPassword(temp);
  await withTx(async (session) => {
    const user = await User.findById(id).session(session);
    if (!user) throw notFound('User');
    user.passwordHash = passwordHash;
    user.mustChangePassword = true;
    user.tokenVersion += 1;
    user.failedLoginCount = 0;
    user.lockedUntil = null;
    await user.save({ session });
    await revokeAllForUser(user._id, session);
    await audit.record({ actor: actorId, action: 'PASSWORD_RESET', entity: 'User', entityId: user._id }, session);
  });
  return { user: await getById(id), temporaryPassword: temp };
}
