/**
 * Error codes and the response envelope (trd.md §6.1, ai-rules.md §8).
 * Copied file: Inventory holds the original.
 */
export const ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  TOKEN_EXPIRED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  ACCOUNT_LOCKED: 403,
  ACCOUNT_DISABLED: 403,
  PASSWORD_CHANGE_REQUIRED: 403,
  NOT_FOUND: 404,
  DUPLICATE: 409,
  INSUFFICIENT_STOCK: 409,
  OVER_RETURN: 409,
  OVER_DELIVERY: 409,
  OVER_PAYMENT: 409,
  ALREADY_DECIDED: 409,
  OPENING_LOCKED: 409,
  BUSINESS_RULE: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
} as const;
export type ErrorCode = keyof typeof ERROR_STATUS;

export interface ErrorDetail {
  path: string;
  message: string;
  [key: string]: unknown;
}

export interface ApiErrorBody {
  success: false;
  error: { code: ErrorCode; message: string; details?: ErrorDetail[]; requestId: string };
}
export interface ListMeta {
  page: number;
  limit: number;
  total: number;
}
export interface ApiSuccessBody<T> {
  success: true;
  data: T;
  meta?: ListMeta;
}
export type ApiBody<T> = ApiSuccessBody<T> | ApiErrorBody;
