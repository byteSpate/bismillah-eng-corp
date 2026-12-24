import { mkdtempSync, rmSync } from 'node:fs';
import { appendFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import mongoose from 'mongoose';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { backup, restore } from '../src/lib/backup';
import { dailyLogFile, requestLogSerializers } from '../src/lib/logger';
import { User } from '../src/modules/users/user.model';
import { createUser, useTestDb } from './helpers';

// Its own data folder: other test files run at the same time and share the usual one.
const data = mkdtempSync(path.join(os.tmpdir(), 'bec-backup-'));
process.env.APP_DATA_DIR = data;
useTestDb();
beforeEach(async () => {
  await rm(data, { recursive: true, force: true });
});
afterAll(() => {
  rmSync(data, { recursive: true, force: true });
});

const { Double, Int32, Long, Decimal128 } = mongoose.mongo;
const NOW = new Date('2026-12-24T20:30:00Z'); // 25 Dec, 02:30 in Dhaka
const things = () => {
  const { db } = mongoose.connection;
  if (!db) throw new Error('no database');
  return db.collection('things');
};
const empty = async (): Promise<void> => {
  for (const c of (await mongoose.connection.db?.collections()) ?? []) await c.deleteMany({});
};
const upload = async (name: string, content: string): Promise<void> => {
  await mkdir(path.join(data, 'uploads'), { recursive: true });
  await writeFile(path.join(data, 'uploads', name), content);
};

describe('backup and restore (architecture.md §7)', () => {
  it('brings back every document with its exact types, and the uploaded files', async () => {
    expect(env().APP_DATA_DIR).toBe(data);
    const user = await createUser('ADMIN');
    const typed = { _id: new mongoose.Types.ObjectId(), i: new Int32(5), d: new Double(5), l: new Long(5), m: new Decimal128('1.10'), at: NOW, none: null, bin: Buffer.from('বাংলা'), list: [{ a: 1 }] };
    await things().insertOne(typed);
    // More than one insert batch, and far more than one gzip chunk.
    await things().insertMany(Array.from({ length: 1200 }, (_, n) => ({ n, text: `${String(n)} `.repeat(100) })));
    await upload('a1.png', 'logo');

    const folder = await backup(NOW);
    expect(path.basename(folder)).toBe('db-2026-12-25-023000');
    await empty();
    await rm(path.join(data, 'uploads'), { recursive: true });
    await restore(folder);

    expect(await User.countDocuments({ _id: user.id, phone: user.phone })).toBe(1);
    expect(await things().countDocuments()).toBe(1201);
    const back = await things().findOne({ _id: typed._id }, { promoteValues: false, promoteLongs: false });
    expect(back?.i).toBeInstanceOf(Int32);
    expect(back?.d).toBeInstanceOf(Double);
    expect(back?.l).toBeInstanceOf(Long);
    expect(String(back?.m)).toBe('1.10');
    expect(back?.at).toEqual(NOW);
    expect(await readFile(path.join(data, 'uploads', 'a1.png'), 'utf8')).toBe('logo');
  });

  it('is the database at one moment: writes made while it runs are left out', async () => {
    await things().insertMany(Array.from({ length: 3000 }, (_, n) => ({ n, text: 'x'.repeat(500) })));
    // The first collection read and the last one, always written in this order.
    const both = ['aa_first', 'zz_last'].map((name) => mongoose.connection.collection(name));
    const state = { stop: false, written: 0 };
    const writer = (async () => {
      while (!state.stop) {
        for (const collection of both) await collection.insertOne({});
        state.written += 1;
      }
    })();
    while (state.written < 3) await new Promise((resolve) => setTimeout(resolve, 5));
    const folder = await backup(NOW);
    state.stop = true;
    await writer;
    const { collections } = JSON.parse(await readFile(path.join(folder, 'manifest.json'), 'utf8')) as { collections: { name: string; count: number }[] };
    const count = (name: string): number => collections.find((c) => c.name === name)?.count ?? -1;
    expect(count('things')).toBe(3000);
    expect(count('aa_first')).toBeLessThan(state.written);
    // Read one after the other without a snapshot, `zz_last` would be ahead.
    expect([0, 1]).toContain(count('aa_first') - count('zz_last'));
  });

  it('never restores over data, from another app, or from a damaged or incomplete backup', async () => {
    await upload('a1.png', 'logo');
    await createUser('ADMIN');
    const folder = await backup(NOW);
    await expect(restore(folder)).rejects.toThrow('not empty');
    await empty();

    await rm(path.join(data, 'backups', 'uploads', 'a1.png'));
    await expect(restore(folder)).rejects.toThrow('1 uploaded files are missing');
    await writeFile(path.join(data, 'backups', 'uploads', 'a1.png'), 'logo');

    const manifest = path.join(folder, 'manifest.json');
    const original = await readFile(manifest, 'utf8');
    await writeFile(manifest, original.replace(/"app": "\w+"/, '"app": "other"'));
    await expect(restore(folder)).rejects.toThrow('backup of other');
    await writeFile(manifest, original);

    await appendFile(path.join(folder, 'users.bson.gz'), 'x');
    await expect(restore(folder)).rejects.toThrow('users.bson.gz is damaged');
    expect(await User.countDocuments()).toBe(0);
    await expect(restore(undefined)).rejects.toThrow('name the backup folder');
  });

  it('keeps 30 days, and copies each uploaded file once', async () => {
    await upload('a1.png', 'logo');
    const days = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);
    for (const n of [31, 30, 1]) await backup(days(n));
    await upload('b2.pdf', 'bill');
    await backup(NOW);
    const root = path.join(data, 'backups');
    expect((await readdir(root)).sort()).toEqual(['db-2026-11-25-023000', 'db-2026-12-24-023000', 'db-2026-12-25-023000', 'uploads']);
    expect((await readdir(path.join(root, 'uploads'))).sort()).toEqual(['a1.png', 'b2.pdf']);
  });
});

describe('the production log (trd.md §5.6)', () => {
  it('never holds the session cookies', async () => {
    const lines: string[] = [];
    const log = pino({}, { write: (line: string) => void lines.push(line) });
    const app = express().use(pinoHttp({ logger: log, serializers: requestLogSerializers }), (_req, res) => {
      res.cookie('bec_at', 'secret-out').sendStatus(204);
    });
    await request(app).get('/api/x').set('Cookie', 'bec_rt=secret-in').set('Authorization', 'Bearer secret-in').expect(204);
    expect(lines.join('')).toContain('"url":"/api/x"');
    expect(lines.join('')).toContain('"statusCode":204');
    expect(lines.join('')).not.toMatch(/secret|cookie/i);
  });

  it('starts a new file when the day changes, without a restart', async () => {
    let today = '2026-12-24';
    const log = dailyLogFile(path.join(data, 'logs'), () => today);
    log.write('one\n');
    today = '2026-12-25';
    log.write('two\n');
    log.write('three\n');
    expect(await readFile(path.join(data, 'logs', 'app-2026-12-24.log'), 'utf8')).toBe('one\n');
    expect(await readFile(path.join(data, 'logs', 'app-2026-12-25.log'), 'utf8')).toBe('two\nthree\n');
    today = 'closed';
    log.write('');
  });
});
