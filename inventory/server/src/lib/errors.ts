import { ERROR_STATUS, type ErrorCode, type ErrorDetail } from '@shared/errors';

/** The only error type services throw. The global handler turns it into the error envelope. */
export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message);
    this.name = 'AppError';
    this.status = ERROR_STATUS[code];
  }
}

export const notFound = (what: string): AppError => new AppError('NOT_FOUND', `${what} was not found.`);
export const forbidden = (): AppError =>
  new AppError('FORBIDDEN', "You don't have access to this. Ask Admin if you need it.");

/** True for MongoDB's duplicate-key error (E11000), raised by a unique index. */
export function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && Reflect.get(err, 'code') === 11000;
}

/** Case-insensitive comparison for unique names ("Cable" = "cable"); queries pass it to hit the index. */
export const CASE_INSENSITIVE = { locale: 'en', strength: 2 } as const;
