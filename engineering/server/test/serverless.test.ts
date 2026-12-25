/** The entry a host without a server uses (ADR-0008), and files kept in the database there. */
import { createServer, type Server } from 'node:http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import * as fileStore from '../src/lib/file-store';
import handler, { isTimer } from '../src/serverless';
import { Setting } from '../src/modules/settings/setting.model';
import { useTestDb } from './helpers';

const SECRET = 'a-timer-secret-of-at-least-32-characters';
useTestDb();

describe('serverless entry (ADR-0008)', () => {
  let server: Server;
  beforeAll(() => {
    process.env.CRON_SECRET = SECRET;
    server = createServer((req, res) => void handler(req, res));
  });
  afterAll(() => {
    delete process.env.CRON_SECRET;
    server.close();
  });

  it('answers the app on its public address', async () => {
    const res = await request(server).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ok', db: 'up' });
    expect((await request(server).get('/api/nothing')).status).toBe(404);
  });

  it('runs a job only for the timer', async () => {
    expect((await request(server).get('/api/jobs/seed')).status).toBe(401);
    expect((await request(server).get('/api/jobs/seed').set('Authorization', 'Bearer wrong')).status).toBe(401);
    expect(await Setting.countDocuments()).toBe(0);
    const timer = { Authorization: `Bearer ${SECRET}` };
    const done = await request(server).get('/api/jobs/stock-integrity').set(timer);
    expect(done.status).toBe(200);
    expect(done.body).toEqual({ success: true, data: { job: 'stock-integrity' } });
    for (const name of ['restore', 'constructor', 'backup']) {
      expect((await request(server).get(`/api/jobs/${name}`).set(timer)).status).toBe(404);
    }
  });

  it('lets nobody in while no secret is set', () => {
    expect(isTimer('Bearer ', '')).toBe(false);
    expect(isTimer('Bearer undefined', undefined)).toBe(false);
    expect(isTimer('Bearer short', 'short')).toBe(false);
    expect(isTimer(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });
});

describe('FILE_STORE=database', () => {
  afterEach(() => {
    env().FILE_STORE = 'disk';
  });

  it('keeps, returns and removes the exact bytes without touching the disk', async () => {
    env().FILE_STORE = 'database';
    const bytes = Buffer.from([0, 255, 1, 128, 10, 13]);
    await fileStore.put('x.png', bytes);
    expect(await fileStore.get('x.png')).toEqual(bytes);
    expect(existsSync(path.join(env().APP_DATA_DIR, 'uploads', 'x.png'))).toBe(false);
    await expect(fileStore.put('x.png', bytes)).rejects.toThrow();
    await fileStore.remove('x.png');
    expect(await fileStore.get('x.png')).toBeNull();
  });
});
