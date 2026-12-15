import type { RequestHandler } from 'express';
import type { Permission } from '@shared/permissions';
import { AppError, forbidden } from '../lib/errors';
import { markAuthorize } from './route-markers';

/** Default deny: the route runs only if the user's role has `permission` (@shared/permissions). */
export function authorize(permission: Permission | 'self'): RequestHandler {
  return markAuthorize((_req, res, next) => {
    const auth = res.locals.auth;
    if (!auth) {
      next(new AppError('UNAUTHENTICATED', 'Please log in.'));
      return;
    }
    if (permission === 'self' || auth.permissions.includes(permission)) {
      next();
      return;
    }
    next(forbidden());
  }, permission);
}
