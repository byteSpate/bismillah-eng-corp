/**
 * Entry point for a host that calls a function per request instead of running a server: Vercel, for the
 * trial (ADR-0008, tools/vercel.mjs). server.ts is the entry everywhere else.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app';
import { TIMED_JOBS } from './jobs/timed';
import { connectDb } from './lib/db';
import { logger } from './lib/logger';

const JOB_PATH = /^\/api\/jobs\/([a-z-]+)$/;
const app = createApp();
let connecting: Promise<unknown> | undefined;

/** One connection per running copy, kept between requests. A failed attempt is tried again by the next. */
function connected(): Promise<unknown> {
  connecting ??= connectDb().catch((err: unknown) => {
    connecting = undefined;
    throw err;
  });
  return connecting;
}

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/** The host's timer sends `Authorization: Bearer <CRON_SECRET>`. Without a secret set, nothing may pass. */
export function isTimer(authorization: string | undefined, secret: string | undefined): boolean {
  if (!secret || secret.length < 32 || !authorization) return false;
  return timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`));
}

function reply(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
const failure = (code: string, message: string): unknown => ({ success: false, error: { code, message, requestId: '' } });

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const name = JOB_PATH.exec((req.url ?? '').split('?')[0] ?? '')?.[1];
  const job = name !== undefined && Object.hasOwn(TIMED_JOBS, name) ? TIMED_JOBS[name] : undefined;
  if (job && !isTimer(req.headers.authorization, process.env.CRON_SECRET)) {
    reply(res, 401, failure('UNAUTHENTICATED', 'Not allowed.'));
    return;
  }
  try {
    await connected();
  } catch (err) {
    logger().error({ err }, 'no database connection');
    reply(res, 503, failure('INTERNAL', 'The database can\'t be reached. Try again in a moment.'));
    return;
  }
  if (!job) {
    app(req, res);
    return;
  }
  try {
    await job();
    reply(res, 200, { success: true, data: { job: name } });
  } catch (err) {
    logger().error({ err, job: name }, 'job failed');
    reply(res, 500, failure('INTERNAL', 'The job failed. See the log.'));
  }
}
