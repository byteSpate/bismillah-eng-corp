import type { Request, RequestHandler } from 'express';
import type { z } from 'zod';

/** Which parts of the request a route validates. Each is a zod schema from @shared. */
export interface InputSpec {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
}
type Out<S> = S extends z.ZodType ? z.output<S> : undefined;
export interface ParsedInput<S extends InputSpec> {
  body: Out<S['body']>;
  query: Out<S['query']>;
  params: Out<S['params']>;
}

/** Removes keys that start with `$` or contain `.` at any depth (NoSQL injection, trd.md §5.5). */
export function stripOperators(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripOperators);
  if (value !== null && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith('$') || k.includes('.')) continue;
      clean[k] = stripOperators(v);
    }
    return clean;
  }
  return value;
}

function parsePart(schema: z.ZodType | undefined, raw: unknown): unknown {
  return schema ? schema.parse(stripOperators(raw ?? {})) : undefined;
}

/**
 * Parses the request with the route's spec. Used by validate() (to fail fast with 400) and by the
 * controller (to get typed input). Parsing is pure, so both see the same result.
 */
export function inputOf<S extends InputSpec>(req: Request, spec: S): ParsedInput<S>;
export function inputOf(req: Request, spec: InputSpec): { body: unknown; query: unknown; params: unknown } {
  return {
    body: parsePart(spec.body, req.body),
    query: parsePart(spec.query, req.query),
    params: parsePart(spec.params, req.params),
  };
}

/** ZodError → 400 VALIDATION_FAILED in the error handler. */
export function validate(spec: InputSpec): RequestHandler {
  return (req, _res, next) => {
    inputOf(req, spec);
    next();
  };
}
