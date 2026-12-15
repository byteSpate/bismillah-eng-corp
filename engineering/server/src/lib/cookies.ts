import type { Request, Response } from 'express';
import { ACCESS_COOKIE, REFRESH_COOKIE, REFRESH_TOKEN_TTL_DAYS } from '../config/constants';
import { env, isProduction } from '../config/env';
import type { ClientInfo, IssuedTokens } from '../modules/auth/tokens';

const SESSION_MAX_AGE_MS = REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

function base(): { httpOnly: true; secure: boolean; sameSite: 'strict' } {
  return { httpOnly: true, secure: isProduction(), sameSite: 'strict' };
}
const refreshPath = (): string => `${env().API_PREFIX}/auth`;

/**
 * The access cookie outlives its 15-minute JWT on purpose: the server can then answer TOKEN_EXPIRED
 * (and the client refreshes) instead of UNAUTHENTICATED.
 */
export function setAuthCookies(res: Response, tokens: IssuedTokens): void {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, { ...base(), path: '/', maxAge: SESSION_MAX_AGE_MS });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, { ...base(), path: refreshPath(), maxAge: SESSION_MAX_AGE_MS });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, { ...base(), path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...base(), path: refreshPath() });
}

export function clientInfo(req: Request): ClientInfo {
  return { ip: req.ip ?? null, userAgent: req.get('user-agent')?.slice(0, 300) ?? null };
}
