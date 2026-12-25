/**
 * Where the bytes of uploaded files are kept (trd.md §5.5). `disk`: APP_DATA_DIR/uploads, the default.
 * `database`: for a host that keeps no disk between requests, as Vercel (ADR-0008). A file is at most
 * 10 MB, under MongoDB's 16 MB for one document.
 */
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { env } from '../config/env';

interface FileContentDoc {
  _id: string;
  bytes: Buffer;
}
const FileContent = mongoose.model<FileContentDoc>(
  'FileContent',
  new mongoose.Schema<FileContentDoc>({ _id: { type: String, required: true }, bytes: { type: Buffer, required: true } }, { versionKey: false }),
  'file_contents',
);

const inDatabase = (): boolean => env().FILE_STORE === 'database';
const uploadsDir = (): string => path.join(env().APP_DATA_DIR, 'uploads');
const pathOf = (storedName: string): string => path.join(uploadsDir(), storedName);

export async function put(storedName: string, bytes: Buffer): Promise<void> {
  if (inDatabase()) {
    await FileContent.create({ _id: storedName, bytes });
    return;
  }
  await mkdir(uploadsDir(), { recursive: true });
  await writeFile(pathOf(storedName), bytes, { flag: 'wx' });
}

/** The bytes, or null when they are gone. */
export async function get(storedName: string): Promise<Buffer | null> {
  if (inDatabase()) {
    const doc = await FileContent.findById(storedName);
    return doc ? Buffer.from(doc.bytes) : null;
  }
  return readFile(pathOf(storedName)).catch((err: unknown) => {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return null;
    throw err;
  });
}

export async function remove(storedName: string): Promise<void> {
  if (inDatabase()) await FileContent.deleteOne({ _id: storedName });
  else await unlink(pathOf(storedName));
}
