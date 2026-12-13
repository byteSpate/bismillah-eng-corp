import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { ROLES, type Role } from '@shared/enums';
import { permissionsFor } from '@shared/permissions';
import { ACCESS_COOKIE } from '../config/constants';
import { env } from '../config/env';
import { AppError } from '../lib/errors';
import { User } from '../modules/users/user.model';

const accessClaimsSchema = z.object({ sub: z.string(), role: z.enum(ROLES), ver: z.number().int() });
export type AccessClaims = z.infer<typeof accessClaimsSchema>;

function readCookie(req: Request, name: string): string | undefined {
  const cookies: unknown = req.cookies;
  if (typeof cookies !== 'object' || cookies === null) return undefined;
  const value: unknown = Reflect.get(cookies, name);
  return typeof value === 'string' ? value : undefined;
}
export { readCookie };

function verifyAccessToken(token: string): AccessClaims {
  try {
    return accessClaimsSchema.parse(jwt.verify(token, env().JWT_ACCESS_SECRET, { algorithms: ['HS256'] }));
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      throw new AppError('TOKEN_EXPIRED', 'Your session expired. Please log in again.');
    }
    throw new AppError('UNAUTHENTICATED', 'Please log in.');
  }
}

async function resolve(req: Request, res: Response, allowPasswordChange: boolean): Promise<void> {
  const token = readCookie(req, ACCESS_COOKIE);
  if (!token) throw new AppError('UNAUTHENTICATED', 'Please log in.');
  const claims = verifyAccessToken(token);
  // Checked on every request, so a password, role or active change ends sessions at once.
  const user = await User.findById(claims.sub, { name: 1, role: 1, isActive: 1, tokenVersion: 1, mustChangePassword: 1 }).lean();
  if (!user?.isActive || user.tokenVersion !== claims.ver) {
    throw new AppError('UNAUTHENTICATED', 'Your session ended. Please log in again.');
  }
  if (user.mustChangePassword && !allowPasswordChange) {
    throw new AppError('PASSWORD_CHANGE_REQUIRED', 'Change your password to continue.');
  }
  res.locals.auth = {
    userId: String(user._id),
    role: user.role,
    name: user.name,
    permissions: permissionsFor(user.role),
    mustChangePassword: user.mustChangePassword,
  };
}

/** Every protected route. Blocks everything while the user must change their password. */
export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  await resolve(req, res, false);
  next();
}

/** Only for /auth/me, /auth/change-password and /auth/logout. */
export async function authenticateAllowingPasswordChange(req: Request, res: Response, next: NextFunction): Promise<void> {
  await resolve(req, res, true);
  next();
}

export function authOf(res: Response): NonNullable<Response['locals']['auth']> {
  const auth = res.locals.auth;
  if (!auth) throw new AppError('UNAUTHENTICATED', 'Please log in.');
  return auth;
}

/** Who is acting, for services whose rules depend on the role (e.g. who may set opening dues). */
export interface Actor {
  id: string;
  role: Role;
}
export function actorOf(res: Response): Actor {
  const auth = authOf(res);
  return { id: auth.userId, role: auth.role };
}
