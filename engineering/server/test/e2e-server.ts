import { randomBytes } from 'node:crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { seed } from '../src/jobs/seed';
import { connectDb, disconnectDb } from '../src/lib/db';
import { User } from '../src/modules/users/user.model';

/**
 * The API for the Playwright run (trd.md §5.9): a new in-memory database, seeded, whose Admin is
 * E2E_LOGIN / E2E_PASSWORD with the password already changed. client/playwright.config.ts starts it.
 * It always makes its own database, so a run can't touch a real one.
 */
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`e2e-server: set ${name}`);
  return value;
}

const phone = required('E2E_LOGIN');
const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
Object.assign(process.env, {
  NODE_ENV: 'test',
  TZ: 'Asia/Dhaka',
  LOG_LEVEL: 'error',
  MONGODB_URI: replSet.getUri('bec_engineering_e2e'),
  JWT_ACCESS_SECRET: randomBytes(32).toString('hex'),
  JWT_REFRESH_SECRET: randomBytes(32).toString('hex'),
  APP_DATA_DIR: './.test-app-data',
  SEED_ADMIN_NAME: 'E2E Admin',
  SEED_ADMIN_PHONE: phone,
  SEED_ADMIN_PASSWORD: required('E2E_PASSWORD'),
});

await connectDb();
await seed();
await User.updateOne({ phone }, { $set: { mustChangePassword: false } });
await disconnectDb();
await import('../src/server');
