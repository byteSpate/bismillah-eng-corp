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
