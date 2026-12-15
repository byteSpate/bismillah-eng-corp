import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { AppError } from '../lib/errors';

/** trd.md §5.5: pdf/jpg/png/xlsx only, at most 10 MB. Files stay in memory; nothing is written to disk here. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const TYPES = {
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: '.xlsx' },
} as const;
export type UploadKind = keyof typeof TYPES;

/** One file in the form field `file`, of the given kind. Errors become the usual error envelope. */
export function uploadOne(kind: UploadKind): RequestHandler {
  const { mime, ext } = TYPES[kind];
  const parse = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
    fileFilter: (_req, file, done) => {
      done(null, file.mimetype === mime || file.originalname.toLowerCase().endsWith(ext));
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
