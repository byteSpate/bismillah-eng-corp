import fs from 'node:fs';
import path from 'node:path';
import pino, { type DestinationStream, type Logger, type SerializedRequest, type SerializedResponse } from 'pino';
import { todayBizDate } from '@shared/dates';
import { env } from '../config/env';

let instance: Logger | undefined;

/**
 * One file per business day (trd.md §5.6). A server can run for weeks, so the file is chosen for each
 * line and not once at start; otherwise `logs:prune` would delete the file still being written.
 * Lines are written at once (sync), so a short job loses none when it exits.
 */
export function dailyLogFile(dir: string, today: () => string = todayBizDate): DestinationStream {
  let day = '';
  let fd: number | undefined;
  return {
    write(line: string): void {
      const now = today();
      if (fd === undefined || now !== day) {
        if (fd !== undefined) fs.closeSync(fd);
        fs.mkdirSync(dir, { recursive: true });
        fd = fs.openSync(path.join(dir, `app-${now}.log`), 'a');
        day = now;
      }
      fs.writeSync(fd, line);
    },
  };
}

/**
 * What a request leaves in the log (trd.md §5.6). Named fields only: the headers hold the session
 * cookies, and whoever reads a log must not be able to log in with it.
 */
export const requestLogSerializers = {
  req: (req: SerializedRequest) => ({
    id: req.id,
    method: req.method,
    url: req.url,
    ip: req.headers['x-forwarded-for'] ?? req.remoteAddress,
    userAgent: req.headers['user-agent'],
  }),
  res: (res: SerializedResponse) => ({ statusCode: res.statusCode }),
};

/** Dev/test: stdout. Production: APP_DATA_DIR/logs/app-YYYY-MM-DD.log (pruned by the `logs:prune` job), or stdout with LOG_TO=stdout. */
export function logger(): Logger {
  if (!instance) {
    const e = env();
    instance =
      e.NODE_ENV === 'production' && e.LOG_TO === 'file'
        ? pino({ level: e.LOG_LEVEL }, dailyLogFile(path.join(e.APP_DATA_DIR, 'logs')))
        : pino({ level: e.LOG_LEVEL });
  }
  return instance;
}
