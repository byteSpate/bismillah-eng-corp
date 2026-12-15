import type { Types } from 'mongoose';
import type { ChangePasswordInput, LoginInput, Me } from '@shared/schemas/auth';
import { permissionsFor } from '@shared/permissions';
import { formatTime } from '@shared/dates';
import {
  IP_FAILURE_LIMIT,
  IP_FAILURE_WINDOW_MINUTES,
  LOCKOUT_MINUTES,
  MAX_FAILED_LOGINS,
} from '../../config/constants';
import { withTx } from '../../lib/db';
import { AppError, notFound } from '../../lib/errors';
import * as audit from '../audit/audit.service';
import { User, type UserDoc } from '../users/user.model';
import { hashPassword, timingSafeDummyCheck, verifyPassword } from './password';
import { RefreshToken } from './refresh-token.model';
import { hashToken, issueTokens, revokeAllForUser, type ClientInfo, type IssuedTokens } from './tokens';

/** A refresh token used again within this window is treated as a multi-tab race, not theft. */
const REUSE_GRACE_MS = 30_000;

type UserWithId = UserDoc & { _id: Types.ObjectId };

export function toMe(user: UserWithId): Me {
  return {
    id: String(user._id),
    name: user.name,
    role: user.role,
    permissions: [...permissionsFor(user.role)],
    mustChangePassword: user.mustChangePassword,
    employeeId: user.employee ? String(user.employee) : null,
  };
}

const invalid = (): AppError => new AppError('INVALID_CREDENTIALS', 'Phone/email or password is incorrect.');
const locked = (until: Date): AppError =>
  new AppError(
    'ACCOUNT_LOCKED',
    `Too many attempts. Try again after ${formatTime(until)}, or ask Admin to reset your password.`,
  );

export async function login(input: LoginInput, client: ClientInfo): Promise<{ me: Me; tokens: IssuedTokens }> {
  const ip = client.ip ?? 'unknown';
  const windowStart = new Date(Date.now() - IP_FAILURE_WINDOW_MINUTES * 60_000);
  if ((await audit.countRecentFailuresFromIp(ip, windowStart)) >= IP_FAILURE_LIMIT) {
    throw new AppError('RATE_LIMITED', 'Too many attempts from this network. Wait a few minutes.');
  }

  const login = input.login.trim();
  const user = await User.findOne(login.includes('@') ? { email: login.toLowerCase() } : { phone: login });
  if (!user) {
    await timingSafeDummyCheck(input.password);
    await audit.record({ actor: null, action: 'LOGIN_FAIL', entity: 'User', ip, reason: 'unknown login' });
    throw invalid();
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    await audit.record({ actor: user._id, action: 'LOGIN_FAIL', entity: 'User', entityId: user._id, ip, reason: 'locked' });
    throw locked(user.lockedUntil);
  }

  if (!(await verifyPassword(input.password, user.passwordHash))) {
    const failures = (user.lockedUntil ? 0 : user.failedLoginCount) + 1;
    const lockNow = failures >= MAX_FAILED_LOGINS;
    const lockedUntil = lockNow ? new Date(now.getTime() + LOCKOUT_MINUTES * 60_000) : null;
    await User.updateOne({ _id: user._id }, { failedLoginCount: lockNow ? 0 : failures, lockedUntil });
    await audit.record({ actor: user._id, action: 'LOGIN_FAIL', entity: 'User', entityId: user._id, ip, reason: 'bad password' });
    if (lockedUntil) throw locked(lockedUntil);
    throw invalid();
  }

  if (!user.isActive) throw new AppError('ACCOUNT_DISABLED', 'This account is disabled. Contact Admin.');

  user.failedLoginCount = 0;
  user.lockedUntil = null;
  user.lastLoginAt = now;
  await user.save();
  const tokens = await issueTokens(user, client);
  await audit.record({ actor: user._id, action: 'LOGIN', entity: 'User', entityId: user._id, ip });
  return { me: toMe(user.toObject()), tokens };
}

export async function refresh(rawToken: string | undefined, client: ClientInfo): Promise<IssuedTokens> {
  const ended = (): AppError => new AppError('UNAUTHENTICATED', 'Your session ended. Please log in again.');
  if (!rawToken) throw ended();
  const token = await RefreshToken.findOne({ tokenHash: hashToken(rawToken) }).lean();
  if (!token || token.expiresAt <= new Date()) throw ended();

  if (token.revokedAt) {
    if (Date.now() - token.revokedAt.getTime() > REUSE_GRACE_MS) {
      // A rotated token came back: assume it was stolen and end the whole family.
      await RefreshToken.updateMany({ familyId: token.familyId, revokedAt: null }, { revokedAt: new Date() });
      await audit.record({
        actor: token.user,
        action: 'TOKEN_REUSE',
        entity: 'User',
        entityId: token.user,
        ip: client.ip ?? undefined,
      });
    }
    throw ended();
  }

  return withTx(async (session) => {
    const rotated = await RefreshToken.updateOne(
      { _id: token._id, revokedAt: null },
      { revokedAt: new Date() },
      { session },
    );
    if (rotated.modifiedCount !== 1) throw ended();
    const user = await User.findById(token.user, { role: 1, tokenVersion: 1, isActive: 1 }).session(session).lean();
    if (!user?.isActive) throw ended();
    return issueTokens(user, client, token.familyId, session);
  });
}

export async function logout(rawToken: string | undefined, userId: string): Promise<void> {
  if (rawToken) {
    const token = await RefreshToken.findOne({ tokenHash: hashToken(rawToken), user: userId }, { familyId: 1 }).lean();
    if (token) await RefreshToken.updateMany({ familyId: token.familyId, revokedAt: null }, { revokedAt: new Date() });
  }
  await audit.record({ actor: userId, action: 'LOGOUT', entity: 'User', entityId: userId });
}

export async function me(userId: string): Promise<Me> {
  const user = await User.findById(userId).lean();
  if (!user) throw notFound('User');
  return toMe(user);
}

/** Ends every other session (tokenVersion + refresh tokens) and returns fresh tokens for this one. */
export async function changePassword(
  userId: string,
  input: ChangePasswordInput,
  client: ClientInfo,
): Promise<{ me: Me; tokens: IssuedTokens }> {
  const user = await User.findById(userId);
  if (!user) throw notFound('User');
  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
    throw new AppError('VALIDATION_FAILED', 'Some fields need attention.', [
      { path: 'currentPassword', message: 'The current password is incorrect' },
    ]);
  }
  const passwordHash = await hashPassword(input.newPassword);
  return withTx(async (session) => {
    user.passwordHash = passwordHash;
    user.mustChangePassword = false;
    user.tokenVersion += 1;
    await user.save({ session });
    await revokeAllForUser(user._id, session);
    const tokens = await issueTokens(user, client, undefined, session);
    await audit.record(
      { actor: user._id, action: 'PASSWORD_CHANGE', entity: 'User', entityId: user._id, ip: client.ip ?? undefined },
      session,
    );
    return { me: toMe(user.toObject()), tokens };
  });
}
