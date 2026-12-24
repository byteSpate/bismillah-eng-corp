/**
 * Cron entry point: `node dist/cli.js <job>` (architecture.md §6). Each job is idempotent.
 * Dev: `pnpm seed` runs `tsx src/cli.ts seed`.
 */
import { connectDb, disconnectDb } from './lib/db';
import { backup, restore } from './lib/backup';
import { logger } from './lib/logger';
import { attendanceCloseDay } from './jobs/attendance-close-day';
import { leaveYearRollover } from './jobs/leave-year-rollover';
import { keepWarm } from './jobs/keep-warm';
import { pruneLogs } from './jobs/logs-prune';
import { seed } from './jobs/seed';
import { stockIntegrity } from './jobs/stock-integrity';

interface Job {
  needsDb: boolean;
  run: () => Promise<unknown>;
}

const JOBS: Record<string, Job> = {
  seed: { needsDb: true, run: seed },
  'logs:prune': { needsDb: false, run: () => pruneLogs() },
  'keep-warm': { needsDb: false, run: keepWarm },
  backup: { needsDb: true, run: () => backup() },
  restore: { needsDb: true, run: () => restore(process.argv[3]) },
  'stock:integrity': { needsDb: true, run: stockIntegrity },
  'attendance:close-day': { needsDb: true, run: () => attendanceCloseDay(process.argv[3]) },
  'leave:year-rollover': { needsDb: true, run: () => leaveYearRollover(process.argv[3]) },
};

async function main(): Promise<void> {
  const name = process.argv[2] ?? '';
  const job = JOBS[name];
  if (!job) {
    throw new Error(`Unknown job "${name}". Jobs: ${Object.keys(JOBS).join(', ')}`);
  }
  if (job.needsDb) await connectDb();
  try {
    await job.run();
  } finally {
    if (job.needsDb) await disconnectDb();
  }
}

main().then(
  () => {
    // For someone at a terminal. Cron gets no output, so it mails only failures.
    if (process.stdout.isTTY) process.stdout.write('Done.\n');
    process.exit(0);
  },
  (err: unknown) => {
    // First to stderr: with a bad setting the log can't even open.
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    logger().error({ err }, 'job failed');
    process.exit(1);
  },
);
