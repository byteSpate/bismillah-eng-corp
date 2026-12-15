import fs from 'node:fs';
import path from 'node:path';
import pino, { type Logger } from 'pino';
import { todayBizDate } from '@shared/dates';
import { env } from '../config/env';

let instance: Logger | undefined;

/** Dev/test: stdout. Production: APP_DATA_DIR/logs/app-YYYY-MM-DD.log (pruned by the `logs:prune` job). */
export function logger(): Logger {
  if (!instance) {
    const e = env();
    if (e.NODE_ENV === 'production') {
      const dir = path.join(e.APP_DATA_DIR, 'logs');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `app-${todayBizDate()}.log`);
      instance = pino({ level: e.LOG_LEVEL }, pino.destination({ dest: file, sync: false, mkdir: true }));
    } else {
      instance = pino({ level: e.LOG_LEVEL });
    }
  }
  return instance;
}
