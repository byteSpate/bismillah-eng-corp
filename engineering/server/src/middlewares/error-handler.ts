import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { ApiErrorBody, ErrorDetail } from '@shared/errors';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';

function bodyParserType(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const type: unknown = Reflect.get(err, 'type');
  return typeof type === 'string' ? type : undefined;
}

function toAppError(err: unknown): AppError | undefined {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    const details: ErrorDetail[] = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return new AppError('VALIDATION_FAILED', 'Some fields need attention.', details);
  }
  if (typeof err === 'object' && err !== null && Reflect.get(err, 'code') === 11000) {
    return new AppError('DUPLICATE', 'This record already exists.');
  }
  const type = bodyParserType(err);
  if (type === 'entity.parse.failed') return new AppError('VALIDATION_FAILED', 'The request body is not valid JSON.');
  if (type === 'entity.too.large') return new AppError('VALIDATION_FAILED', 'The request is too large.');
  return undefined;
}

/** The single place that turns errors into the error envelope (ai-rules.md §8). Never leaks stacks. */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = res.locals.requestId;
  const known = toAppError(err);
  const appError = known ?? new AppError('INTERNAL', 'Something went wrong on our side. Try again in a moment.');
  if (!known) logger().error({ err, requestId, method: req.method, url: req.originalUrl }, 'unhandled error');
  const body: ApiErrorBody = {
    success: false,
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details ? { details: appError.details } : {}),
      requestId,
    },
  };
  if (res.headersSent) return;
  res.status(appError.status).json(body);
}

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new AppError('NOT_FOUND', 'This address does not exist.'));
}
