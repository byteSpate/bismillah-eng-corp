/**
 * Uploaded files (schema.md §1 files, trd.md §5.5): stored under APP_DATA_DIR/uploads with a random
 * name, outside the web root, and read back only through `GET /files/:id`, which checks the owner.
 */
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import mongoose, { type ClientSession, type Types } from 'mongoose';
import type { FileOwnerType } from '@shared/enums';
import { can, type Permission } from '@shared/permissions';
import type { FileInfo } from '@shared/schemas/customer-orders';
import { env } from '../../config/env';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { logger } from '../../lib/logger';
import type { Actor } from '../../middlewares/authenticate';
import { kindOf, mimeOf } from '../../middlewares/upload';
import { StoredFile, type FileDoc } from './file.model';

/** Who may read a file, by what it belongs to. Owners without an entry here are never served. */
const READ_PERMISSION: Partial<Record<FileOwnerType, Permission>> = {
  CUSTOMER_ORDER: 'eng.manage',
  BILL: 'eng.manage',
  COMPANY_LOGO: 'settings.manage',
};

export interface Upload {
  buffer: Buffer;
  originalname: string;
  size: number;
}

const uploadsDir = (): string => path.join(env().APP_DATA_DIR, 'uploads');
const pathOf = (storedName: string): string => path.join(uploadsDir(), storedName);

export function infoOf(f: Pick<FileDoc, 'originalName' | 'mimeType' | 'size'> & { _id: Types.ObjectId }): FileInfo {
  return { id: String(f._id), originalName: f.originalName, mimeType: f.mimeType, size: f.size };
}

/**
 * Writes the bytes, then runs `record` (which saves the File row and links it, inside the caller's
 * transaction). If `record` fails, the bytes are removed again so no orphan stays on disk.
 */
export async function store<T>(
  upload: Upload,
  owner: { type: FileOwnerType; id: Types.ObjectId | null },
  actor: Actor,
  record: (save: (session: ClientSession) => Promise<FileDoc & { _id: Types.ObjectId }>) => Promise<T>,
): Promise<T> {
  const kind = kindOf(upload.originalname);
  if (!kind) throw new AppError('VALIDATION_FAILED', 'Upload a .pdf, .jpg or .png file.');
  const storedName = `${randomBytes(16).toString('hex')}.${kind}`;
  await mkdir(uploadsDir(), { recursive: true });
  await writeFile(pathOf(storedName), upload.buffer, { flag: 'wx' });
  const originalName = path.basename(upload.originalname).slice(0, 200);
  try {
    return await record(async (session) => {
      const [doc] = await StoredFile.create(
        [{ ownerType: owner.type, ownerId: owner.id, originalName, storedName, mimeType: mimeOf(kind), size: upload.size, createdBy: actor.id }],
        { session },
      );
      if (!doc) throw new Error('file was not saved');
      return doc.toObject();
    });
  } catch (err) {
    await unlink(pathOf(storedName)).catch(() => undefined);
    throw err;
  }
}

/** The file and where it is on disk, if the actor may read what it belongs to. */
export async function forReading(id: string, actor: Actor): Promise<{ file: FileDoc; absolutePath: string }> {
  const file = await StoredFile.findById(id).lean();
  if (!file) throw notFound('File');
  const permission = READ_PERMISSION[file.ownerType];
  if (!permission || !can(actor.role, permission)) throw forbidden();
  return { file, absolutePath: pathOf(file.storedName) };
}

/**
 * The bytes of a file the server itself prints (the logo). A missing one is logged and left out: a
 * restored database without its uploads folder must still print invoices.
 */
export async function bytesForPrinting(id: string): Promise<Buffer | null> {
  const file = mongoose.isValidObjectId(id) ? await StoredFile.findById(id).lean() : null;
  try {
    if (!file) throw new Error('no file record');
    return await readFile(pathOf(file.storedName));
  } catch (err) {
    logger().warn({ err, fileId: id }, 'stored file could not be read for printing');
    return null;
  }
}
