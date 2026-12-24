import { env } from './config/env';
import { createApp } from './app';
import { connectDb, disconnectDb } from './lib/db';
import { logger } from './lib/logger';

async function main(): Promise<void> {
  const e = env();
  await connectDb();
  const server = createApp().listen(e.PORT, () => {
    logger().info({ port: e.PORT, prefix: e.API_PREFIX }, 'engineering server listening');
  });
  const shutdown = (signal: string): void => {
    logger().info({ signal }, 'shutting down');
    server.close(() => {
      void disconnectDb().finally(() => process.exit(0));
    });
  };
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
}

main().catch((err: unknown) => {
  process.stderr.write(`Failed to start: ${err instanceof Error ? err.message : String(err)}\n`);
  logger().fatal({ err }, 'failed to start');
  process.exit(1);
});
