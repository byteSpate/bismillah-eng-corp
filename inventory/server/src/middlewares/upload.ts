import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { AppError } from '../lib/errors';

/** trd.md §5.5: pdf/jpg/png/xlsx only, at most 10 MB. Files stay in memory; nothing is written to disk here. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const TYPES = {
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', exts: ['.xlsx'] },
  pdf: { mime: 'application/pdf', exts: ['.pdf'] },
  jpg: { mime: 'image/jpeg', exts: ['.jpg', '.jpeg'] },
  png: { mime: 'image/png', exts: ['.png'] },
} as const;
export type UploadKind = keyof typeof TYPES;

/** The kind of an accepted file, by its extension (the stored name keeps it). */
export function kindOf(originalName: string): UploadKind | undefined {
  const name = originalName.toLowerCase();
  return (Object.keys(TYPES) as UploadKind[]).find((k) => TYPES[k].exts.some((e) => name.endsWith(e)));
}
export function mimeOf(kind: UploadKind): string {
  return TYPES[kind].mime;
}

/** One file in the form field `file`, of one of the given kinds. Errors become the usual error envelope. */
export function uploadOne(...kinds: [UploadKind, ...UploadKind[]]): RequestHandler {
  const ext = kinds.flatMap((k) => TYPES[k].exts.slice(0, 1)).join(', ');
  const parse = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
    fileFilter: (_req, file, done) => {
      // The extension decides; a browser's MIME type for the same file varies.
      const kind = kindOf(file.originalname);
      done(null, kind !== undefined && kinds.includes(kind));
    },
  }).single('file');
  return (req: Request, res: Response, next: NextFunction) => {
    parse(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        next(new AppError('VALIDATION_FAILED', 'The file is larger than 10 MB.'));
        return;
      }
      if (err) {
        next(new AppError('VALIDATION_FAILED', `Upload one ${ext} file in the "file" field.`));
        return;
      }
      if (!req.file) {
        next(new AppError('VALIDATION_FAILED', `Choose a ${ext} file to upload.`));
        return;
      }
      next();
    });
  };
}

/** The uploaded file as an ArrayBuffer (a copy, so it doesn't share Node's buffer pool). */
export function uploadedBytes(req: Request): ArrayBuffer {
  const file = req.file;
  if (!file) throw new AppError('VALIDATION_FAILED', 'Choose a file to upload.');
  const copy = new ArrayBuffer(file.buffer.byteLength);
  new Uint8Array(copy).set(file.buffer);
  return copy;
}
