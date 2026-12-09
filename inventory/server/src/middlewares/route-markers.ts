import type { RequestHandler } from 'express';

/** Set on every handler made by authorize() and on publicRoute, so the route-permission test can find them. */
export const AUTHORIZE_MARK = Symbol.for('bec.authorize');
export const PUBLIC_MARK = Symbol.for('bec.public');

type Marked = RequestHandler & { [AUTHORIZE_MARK]?: string; [PUBLIC_MARK]?: true };

export function markAuthorize(handler: RequestHandler, permission: string): RequestHandler {
  const marked: Marked = handler;
  marked[AUTHORIZE_MARK] = permission;
  return marked;
}

/** Explicitly public routes (only /auth/login, /auth/refresh, /health). */
export const publicRoute: RequestHandler = Object.assign<RequestHandler, { [PUBLIC_MARK]: true }>(
  (_req, _res, next) => {
    next();
  },
  { [PUBLIC_MARK]: true },
);

export function permissionOf(handler: unknown): string | undefined {
  if (typeof handler !== 'function') return undefined;
  const value: unknown = Reflect.get(handler, AUTHORIZE_MARK);
  return typeof value === 'string' ? value : undefined;
}
export function isPublic(handler: unknown): boolean {
  return typeof handler === 'function' && Reflect.get(handler, PUBLIC_MARK) === true;
}
