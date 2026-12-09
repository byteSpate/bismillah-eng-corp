import type { z } from 'zod';
import type { ErrorCode } from '@shared/errors';
import { errorEnvelopeSchema, successEnvelopeSchema, type listMetaSchema } from '@shared/schemas/envelope';

/**
 * The one HTTP client (architecture.md: client state). Every call:
 * - sends the CSRF header and the session cookies;
 * - unwraps the `{ success, data, meta }` envelope and checks `data` with a zod schema;
 * - on 401 TOKEN_EXPIRED refreshes once (single flight for parallel calls) and retries;
 * - throws ApiError with the server's code, message and field details.
 */
export const API_PREFIX = '/api';
const CSRF_HEADER = { 'X-Requested-With': 'bec' } as const;

export interface FieldError {
  path: string;
  message: string;
}
export type ListMeta = z.infer<typeof listMetaSchema>;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details: readonly FieldError[] = [],
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/* ---------- session-ended signal (AuthProvider listens) ---------- */

const sessionEndedListeners = new Set<() => void>();
export function onSessionEnded(listener: () => void): () => void {
  sessionEndedListeners.add(listener);
  return () => {
    sessionEndedListeners.delete(listener);
  };
}
function endSession(): void {
  for (const listener of sessionEndedListeners) listener();
}

/* ---------- refresh, single flight ---------- */

let refreshing: Promise<boolean> | null = null;
function refreshOnce(): Promise<boolean> {
  refreshing ??= fetch(`${API_PREFIX}/auth/refresh`, {
    method: 'POST',
    headers: CSRF_HEADER,
    credentials: 'same-origin',
  })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/* ---------- core ---------- */

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type Query = Record<string, string | number | boolean | null | undefined>;

interface Options {
  body?: unknown;
  form?: FormData;
  query?: Query;
  idempotencyKey?: string;
  accept?: string;
}

function urlOf(path: string, query?: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return `${API_PREFIX}${path}${qs ? `?${qs}` : ''}`;
}

const SESSION_PATHS = ['/auth/login', '/auth/refresh', '/auth/me'];

/** Sends the request; returns the response when it is 2xx, otherwise throws ApiError (after one refresh). */
async function request(method: Method, path: string, options: Options, retried = false): Promise<Response> {
  const headers: Record<string, string> = { ...CSRF_HEADER, Accept: options.accept ?? 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(urlOf(path, options.query), {
      method,
      headers,
      credentials: 'same-origin',
      // FormData sets its own multipart Content-Type with the boundary.
      body: options.form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    });
  } catch {
    throw new ApiError(0, 'INTERNAL', "Can't reach the server. Check the connection and try again.");
  }
  if (res.ok) return res;

  const json: unknown = await res.json().catch(() => undefined);
  const parsed = errorEnvelopeSchema.safeParse(json);
  const error = parsed.success
    ? new ApiError(
        res.status,
        parsed.data.error.code,
        parsed.data.error.message,
        parsed.data.error.details ?? [],
        parsed.data.error.requestId,
      )
    : new ApiError(res.status, 'INTERNAL', 'Something went wrong on our side. Try again in a moment.');

  if (error.code === 'TOKEN_EXPIRED' && !retried) {
    if (await refreshOnce()) return request(method, path, options, true);
    endSession();
  } else if (res.status === 401 && !SESSION_PATHS.includes(path)) {
    endSession();
  }
  throw error;
}

async function call(
  method: Method,
  path: string,
  options: Options,
): Promise<{ data: unknown; meta?: ListMeta }> {
  const res = await request(method, path, options);
  if (res.status === 204) return { data: undefined };
  const json: unknown = await res.json().catch(() => undefined);
  const parsed = successEnvelopeSchema.safeParse(json);
  if (!parsed.success) throw new ApiError(res.status, 'INTERNAL', 'The server sent an unexpected answer.');
  return parsed.data.meta ? { data: parsed.data.data, meta: parsed.data.meta } : { data: parsed.data.data };
}

/** "attachment; filename="products.xlsx"" → products.xlsx */
function fileNameOf(res: Response, fallback: string): string {
  const match = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '');
  return match?.[1] ?? fallback;
}

function parseWith<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ApiError(200, 'INTERNAL', 'The server sent an unexpected answer.');
  return parsed.data;
}

export const api = {
  async get<S extends z.ZodType>(path: string, schema: S, query?: Query): Promise<z.output<S>> {
    const { data } = await call('GET', path, query ? { query } : {});
    return parseWith(schema, data);
  },
  async list<S extends z.ZodType>(
    path: string,
    item: S,
    query?: Query,
  ): Promise<{ rows: z.output<S>[]; meta: ListMeta }> {
    const { data, meta } = await call('GET', path, query ? { query } : {});
    const rows = Array.isArray(data) ? data.map((row) => parseWith(item, row)) : [];
    return { rows, meta: meta ?? { page: 1, limit: rows.length, total: rows.length } };
  },
  async send<S extends z.ZodType>(
    method: Exclude<Method, 'GET'>,
    path: string,
    schema: S,
    body?: unknown,
    idempotencyKey?: string,
  ): Promise<z.output<S>> {
    const { data } = await call(method, path, {
      ...(body === undefined ? {} : { body }),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
    return parseWith(schema, data);
  },
  /** One file in the form field `file` (trd.md: multipart only for uploads). */
  async upload<S extends z.ZodType>(
    path: string,
    schema: S,
    file: File,
    query?: Query,
  ): Promise<z.output<S>> {
    const form = new FormData();
    form.append('file', file);
    const { data } = await call('POST', path, { form, ...(query ? { query } : {}) });
    return parseWith(schema, data);
  },
  /** Fetches a file route with the session and saves it through the browser. */
  async download(path: string, fallbackName: string, query?: Query): Promise<void> {
    const res = await request('GET', path, { accept: '*/*', ...(query ? { query } : {}) });
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = fileNameOf(res, fallbackName);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  /** For 204 answers (logout, delete). */
  async sendNoContent(method: Exclude<Method, 'GET'>, path: string, body?: unknown): Promise<void> {
    await call(method, path, body === undefined ? {} : { body });
  },
};
