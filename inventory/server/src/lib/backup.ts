/**
 * Backups that need nothing but Node (architecture.md §7), since shared hosts have no `mongodump`.
 *   <backups>/db-YYYY-MM-DD-HHmmss/   manifest.json + one <collection>.bson.gz per collection
 *   <backups>/uploads/                every uploaded file, once (their names never repeat or change)
 * The collection files hold plain BSON documents, the format `mongorestore` reads too.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { constants, copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import mongoose from 'mongoose';
import { z } from 'zod';
import { APP_NAME, BACKUP_KEEP_DAYS } from '../config/constants';
import { env } from '../config/env';
import { logger } from './logger';

const { BSON } = mongoose.mongo;
/** Keep every number as the type it was stored as (int, long, double). */
const EXACT = { promoteValues: false, promoteLongs: false, promoteBuffers: false } as const;
const INSERT_BATCH = 500;
const BACKUP_DIR_NAME = /^db-(\d{4}-\d{2}-\d{2})-\d{6}$/;
const FILE_NAME = /^[\w.-]+$/;

const manifestSchema = z.object({
  format: z.literal(1),
  app: z.string(),
  createdAt: z.string(),
  collections: z.array(
    z.object({ name: z.string().min(1), file: z.string().regex(FILE_NAME), count: z.number().int().min(0), sha256: z.string() }),
  ),
  uploads: z.array(z.string().regex(FILE_NAME)),
});
export type BackupManifest = z.infer<typeof manifestSchema>;

function database(): mongoose.mongo.Db {
  const { db } = mongoose.connection;
  if (!db) throw new Error('backup: not connected to the database');
  return db;
}
async function collectionNames(): Promise<string[]> {
  const found = await database().listCollections({ type: 'collection' }, { nameOnly: true }).toArray();
  return found.map((c) => c.name).filter((name) => !name.startsWith('system.')).sort();
}
async function filesIn(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch((err: unknown) => {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return [];
    throw err;
  });
  return entries.filter((e) => e.isFile() && FILE_NAME.test(e.name) && !e.name.endsWith('.partial')).map((e) => e.name).sort();
}
async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}
/** Copies the files `to` doesn't have yet. A half-copied file never gets its final name. */
async function copyMissing(names: readonly string[], from: string, to: string): Promise<number> {
  await mkdir(to, { recursive: true, mode: 0o700 });
  const have = new Set(await filesIn(to));
  const missing = names.filter((n) => !have.has(n));
  for (const name of missing) {
    const partial = path.join(to, `${name}.partial`);
    await copyFile(path.join(from, name), partial, constants.COPYFILE_FICLONE);
    await rename(partial, path.join(to, name));
  }
  return missing.length;
}

const uploadsDir = (): string => path.join(env().APP_DATA_DIR, 'uploads');
const backupsDir = (): string => env().BACKUP_DIR ?? path.join(env().APP_DATA_DIR, 'backups');

/** `YYYY-MM-DD-HHmmss` in Asia/Dhaka, which has no daylight saving. */
function stamp(now: Date): string {
  const local = new Date(now.getTime() + 6 * 60 * 60 * 1000).toISOString();
  return `${local.slice(0, 10)}-${local.slice(11, 19).replaceAll(':', '')}`;
}

/**
 * Saves the whole database as it was at one moment (a snapshot session), then any new uploads, and
 * deletes backups older than BACKUP_KEEP_DAYS. Returns the new backup's folder.
 */
export async function backup(now: Date = new Date()): Promise<string> {
  const root = backupsDir();
  const target = path.join(root, `db-${stamp(now)}`);
  const partial = `${target}.partial`;
  await mkdir(partial, { recursive: true, mode: 0o700 });
  const names = await collectionNames();
  const session = mongoose.connection.getClient().startSession({ snapshot: true });
  try {
    const collections: BackupManifest['collections'] = [];
    for (const name of names) {
      const file = `${name}.bson.gz`;
      let count = 0;
      const cursor = database().collection(name).find({}, { session, ...EXACT });
      async function* documents(): AsyncGenerator<Uint8Array> {
        for await (const doc of cursor) {
          count += 1;
          yield BSON.serialize(doc);
        }
      }
      await pipeline(Readable.from(documents()), createGzip(), createWriteStream(path.join(partial, file), { mode: 0o600 }));
      collections.push({ name, file, count, sha256: await sha256(path.join(partial, file)) });
    }
    // After the database: a file is written before its record, so every record's file is here.
    const uploads = await filesIn(uploadsDir());
    const copied = await copyMissing(uploads, uploadsDir(), path.join(root, 'uploads'));
    const manifest: BackupManifest = { format: 1, app: APP_NAME, createdAt: now.toISOString(), collections, uploads };
    await writeFile(path.join(partial, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
    await rename(partial, target);
    const removed = await prune(root, now);
    const documents = collections.reduce((sum, c) => sum + c.count, 0);
    logger().info({ target, documents, uploads: uploads.length, copied, removed }, 'backup done');
    return target;
  } catch (err) {
    await rm(partial, { recursive: true, force: true });
    throw err;
  } finally {
    await session.endSession();
  }
}

async function prune(root: string, now: Date): Promise<number> {
  const cutoff = stamp(new Date(now.getTime() - BACKUP_KEEP_DAYS * 24 * 60 * 60 * 1000)).slice(0, 10);
  let removed = 0;
  for (const name of await readdir(root)) {
    const day = BACKUP_DIR_NAME.exec(name)?.[1];
    if (day && day < cutoff) {
      await rm(path.join(root, name), { recursive: true });
      removed += 1;
    }
  }
  return removed;
}

/** The documents of one backup file, one at a time: each starts with its own length. */
async function* documentsIn(file: string): AsyncGenerator<mongoose.mongo.Document> {
  const source = createReadStream(file);
  const unzipped = createGunzip();
  source.on('error', (err) => unzipped.destroy(err));
  let rest: Buffer = Buffer.alloc(0);
  const chunks: AsyncIterable<unknown> = source.pipe(unzipped);
  for await (const chunk of chunks) {
    if (!Buffer.isBuffer(chunk)) throw new Error('restore: expected binary data');
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    while (rest.length >= 4 && rest.length >= rest.readInt32LE(0)) {
      const size = rest.readInt32LE(0);
      yield BSON.deserialize(rest.subarray(0, size), EXACT);
      rest = rest.subarray(size);
    }
  }
  if (rest.length > 0) throw new Error(`restore: ${path.basename(file)} ends in the middle of a document`);
}

/**
 * Puts a backup into the database MONGODB_URI names, which must be empty: it never overwrites or
 * mixes with data. Everything is checked before the first write. Uploads come back too.
 */
export async function restore(folder: string | undefined): Promise<void> {
  if (!folder) throw new Error('restore: name the backup folder, e.g. restore app-data/backups/db-2026-12-24-023000');
  const dir = path.resolve(folder);
  const manifest = manifestSchema.parse(JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')));
  if (manifest.app !== APP_NAME) throw new Error(`restore: this is a backup of ${manifest.app}, not ${APP_NAME}`);

  for (const c of manifest.collections) {
    if ((await sha256(path.join(dir, c.file))) !== c.sha256) throw new Error(`restore: ${c.file} is damaged`);
  }
  const savedUploads = path.join(path.dirname(dir), 'uploads');
  const saved = new Set(await filesIn(savedUploads));
  const lost = manifest.uploads.filter((n) => !saved.has(n));
  if (lost.length > 0) throw new Error(`restore: ${String(lost.length)} uploaded files are missing from ${savedUploads}`);
  for (const name of await collectionNames()) {
    if (await database().collection(name).findOne({})) {
      throw new Error(`restore: the database is not empty (${name}). Point MONGODB_URI at a new database name`);
    }
  }

  for (const c of manifest.collections) {
    const collection = database().collection(c.name);
    let batch: mongoose.mongo.Document[] = [];
    let count = 0;
    const flush = async (): Promise<void> => {
      if (batch.length > 0) count += (await collection.insertMany(batch)).insertedCount;
      batch = [];
    };
    for await (const doc of documentsIn(path.join(dir, c.file))) {
      batch.push(doc);
      if (batch.length >= INSERT_BATCH) await flush();
    }
    await flush();
    if (count !== c.count) throw new Error(`restore: ${c.name} has ${String(count)} documents, the backup says ${String(c.count)}`);
  }
  const copied = await copyMissing(manifest.uploads, savedUploads, uploadsDir());
  logger().info({ from: dir, collections: manifest.collections.length, copied }, 'restore done');
}
