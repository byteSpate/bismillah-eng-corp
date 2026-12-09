import type { NextFunction, Request, Response } from 'express';
import { CSRF_HEADER, CSRF_VALUE } from '../config/constants';
import { AppError } from '../lib/errors';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Same origin + SameSite=Strict cookies + this header on every state-changing request (trd.md §5.5). */
export function requireCsrfHeader(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE.has(req.method) || req.get(CSRF_HEADER) === CSRF_VALUE) {
    next();
    return;
  }
  next(new AppError('FORBIDDEN', 'This request is missing a required header. Reload the page and try again.'));
}
