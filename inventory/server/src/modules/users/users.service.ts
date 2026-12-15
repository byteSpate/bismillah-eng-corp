import type { Types } from 'mongoose';
import type { CreateUserInput, UpdateUserInput, UserListQuery, UserView, UserWithTempPassword } from '@shared/schemas/users';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import { escapeRegex, pageWindow } from '../../lib/pagination';
import * as audit from '../audit/audit.service';
import { hashPassword, temporaryPassword } from '../auth/password';
import { revokeAllForUser } from '../auth/tokens';
import { User, type UserDoc } from './user.model';

type UserRow = Pick<
  UserDoc,
  'name' | 'phone' | 'email' | 'role' | 'isActive' | 'mustChangePassword' | 'lockedUntil' | 'lastLoginAt' | 'createdAt'
> & { _id: Types.ObjectId };

export function toView(u: UserRow): UserView {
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
  return { rows: rows.map(toView), total };
}

export async function getById(id: string): Promise<UserView> {
  const user = await User.findById(id, VIEW_FIELDS).lean();
  if (!user) throw notFound('User');
  return toView(user);
}

async function assertUnique(phone: string, email: string | undefined): Promise<void> {
  const clash = await User.findOne({ $or: [{ phone }, ...(email ? [{ email }] : [])] }, { phone: 1, email: 1 }).lean();
  if (!clash) return;
  const path = clash.phone === phone ? 'phone' : 'email';
  throw new AppError('DUPLICATE', 'A user with these details already exists.', [
    { path, message: `Another user already has this ${path}` },
  ]);
}

export async function create(input: CreateUserInput, actorId: string): Promise<UserWithTempPassword> {
  await assertUnique(input.phone, input.email);
  const temp = temporaryPassword();
  const passwordHash = await hashPassword(temp);
  const user = await withTx(async (session) => {
    const [created] = await User.create(
      [{ ...input, email: input.email ?? null, passwordHash, mustChangePassword: true, createdBy: actorId }],
      { session },
    );
    if (!created) throw new Error('user was not created');
    await audit.record(
      { actor: actorId, action: 'CREATE', entity: 'User', entityId: created._id, after: { role: created.role } },
      session,
    );
    return created;
  });
  return { user: toView(user.toObject()), temporaryPassword: temp };
}

export async function update(id: string, input: UpdateUserInput, actorId: string): Promise<UserView> {
  if (id === actorId && (input.role !== undefined || input.isActive === false)) {
    throw new AppError('BUSINESS_RULE', "You can't change your own role or disable your own account.");
  }
  return withTx(async (session) => {
    const user = await User.findById(id).session(session);
    if (!user) throw notFound('User');
    const before = { name: user.name, role: user.role, isActive: user.isActive };
    const endsSessions =
      (input.role !== undefined && input.role !== user.role) ||
      (input.isActive !== undefined && input.isActive !== user.isActive);
    if (input.name !== undefined) user.name = input.name;
    if (input.role !== undefined) user.role = input.role;
    if (input.isActive !== undefined) user.isActive = input.isActive;
    if (endsSessions) {
      user.tokenVersion += 1;
      await revokeAllForUser(user._id, session);
    }
    await user.save({ session });
    await audit.record(
      { actor: actorId, action: 'UPDATE', entity: 'User', entityId: user._id, before, after: input },
      session,
    );
    return toView(user.toObject());
  });
}

/** One-time temporary password; the user must change it at next login. Also unlocks the account. */
export async function resetPassword(id: string, actorId: string): Promise<UserWithTempPassword> {
  const temp = temporaryPassword();
  const passwordHash = await hashPassword(temp);
  return withTx(async (session) => {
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
    return { user: toView(user.toObject()), temporaryPassword: temp };
  });
}
