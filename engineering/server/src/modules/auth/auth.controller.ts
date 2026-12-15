import type { Request, Response } from 'express';
import { changePasswordSchema, loginSchema } from '@shared/schemas/auth';
import { REFRESH_COOKIE } from '../../config/constants';
import { clearAuthCookies, clientInfo, setAuthCookies } from '../../lib/cookies';
import { sendNoContent, sendOk } from '../../lib/respond';
import { authOf, readCookie } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as authService from './auth.service';

export const loginInput = { body: loginSchema };
export const changePasswordInput = { body: changePasswordSchema };

export async function login(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, loginInput);
  const { me, tokens } = await authService.login(body, clientInfo(req));
  setAuthCookies(res, tokens);
  sendOk(res, { user: me, mustChangePassword: me.mustChangePassword });
}

export async function refresh(req: Request, res: Response): Promise<void> {
  try {
    const tokens = await authService.refresh(readCookie(req, REFRESH_COOKIE), clientInfo(req));
    setAuthCookies(res, tokens);
    sendNoContent(res);
  } catch (err) {
    clearAuthCookies(res);
    throw err;
  }
}

export async function logout(req: Request, res: Response): Promise<void> {
  await authService.logout(readCookie(req, REFRESH_COOKIE), authOf(res).userId);
  clearAuthCookies(res);
  sendNoContent(res);
}

export async function me(_req: Request, res: Response): Promise<void> {
  sendOk(res, await authService.me(authOf(res).userId));
}

export async function changePassword(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, changePasswordInput);
  const { me: user, tokens } = await authService.changePassword(authOf(res).userId, body, clientInfo(req));
  setAuthCookies(res, tokens);
  sendOk(res, user);
}
