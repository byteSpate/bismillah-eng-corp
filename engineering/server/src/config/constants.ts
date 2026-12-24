export const ACCESS_COOKIE = 'bec_at';
export const REFRESH_COOKIE = 'bec_rt';
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_DAYS = 7;
export const BCRYPT_COST = 12;
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MINUTES = 15;
export const IP_FAILURE_LIMIT = 20;
export const IP_FAILURE_WINDOW_MINUTES = 15;
export const IDEMPOTENCY_TTL_SECONDS = 48 * 60 * 60;
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'bec';
export const LOG_RETENTION_DAYS = 14;
export const BACKUP_KEEP_DAYS = 30;
/** Written into each backup, so one app's can't be restored into the other. */
export const APP_NAME = 'engineering';
/** The API's address as browsers see it. API_PREFIX can differ: some web servers strip `/api` before Node. */
export const PUBLIC_API_PATH = '/api';
