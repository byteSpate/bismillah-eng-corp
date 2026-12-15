import fs from 'node:fs/promises';
import path from 'node:path';
import { LOG_RETENTION_DAYS } from '../config/constants';
import { env } from '../config/env';
import { logger } from '../lib/logger';

const LOG_FILE = /^app-(\d{4}-\d{2}-\d{2})\.log$/;

/** Deletes app logs older than the retention period (trd.md §5.6: 14 days). */
export async function pruneLogs(now: Date = new Date()): Promise<number> {
  const dir = path.join(env().APP_DATA_DIR, 'logs');
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch {
    return 0;
  }
  const cutoff = now.getTime() - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const file of files) {
    const day = LOG_FILE.exec(file)?.[1];
    if (day && new Date(`${day}T00:00:00+06:00`).getTime() < cutoff) {
      await fs.rm(path.join(dir, file));
      removed += 1;
    }
  }
  logger().info({ removed }, 'logs:prune done');
  return removed;
}
