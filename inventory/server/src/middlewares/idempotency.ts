import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors';
import { IdempotencyKey } from './idempotency-key.model';

const KEY = /^[A-Za-z0-9_-]{8,100}$/;
const PENDING = 0;

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && Reflect.get(err, 'code') === 11000;
}

/**
 * Stock and money creates (trd.md §5.2). The client sends `Idempotency-Key`; a repeat with the same
 * key and body gets the stored response for 48 h, a repeat with a different body gets 409 DUPLICATE.
 * Only 2xx responses are kept, so a failed attempt can be retried with the same key.
 */
export async function idempotency(req: Request, res: Response, next: NextFunction): Promise<void> {
  const key = req.get('idempotency-key');
  if (!key || !KEY.test(key)) {
    throw new AppError('VALIDATION_FAILED', 'This request needs an Idempotency-Key header.', [
      { path: 'Idempotency-Key', message: 'Required: 8–100 letters, digits, - or _' },
    ]);
  }
  const userId = res.locals.auth?.userId;
  if (!userId) throw new AppError('UNAUTHENTICATED', 'Please log in.');
  const route = `${req.method} ${req.baseUrl}${req.path}`;
  const bodyHash = createHash('sha256').update(JSON.stringify(req.body ?? null)).digest('hex');

  try {
    await IdempotencyKey.create({ _id: key, user: userId, route, bodyHash, statusCode: PENDING, response: null });
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;
    const existing = await IdempotencyKey.findById(key).lean();
    if (!existing || String(existing.user) !== userId || existing.route !== route || existing.bodyHash !== bodyHash) {
      throw new AppError('DUPLICATE', 'This request key was already used for a different request.');
    }
    if (existing.statusCode === PENDING) {
      throw new AppError('DUPLICATE', 'This request is still being processed. Wait a moment and check the list.');
    }
    res.setHeader('Idempotent-Replay', 'true');
    res.status(existing.statusCode).json(existing.response);
    return;
  }

  const send = res.json.bind(res);
  res.json = (body: unknown): Response => {
    const status = res.statusCode;
    const save =
      status >= 200 && status < 300
        ? IdempotencyKey.updateOne({ _id: key }, { statusCode: status, response: body })
        : IdempotencyKey.deleteOne({ _id: key });
    save.then(
      () => send(body),
      (saveErr: unknown) => {
        res.locals.idempotencyError = saveErr;
        send(body);
      },
    );
    return res;
  };
  next();
}
