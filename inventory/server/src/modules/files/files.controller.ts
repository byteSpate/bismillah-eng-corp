import { readFile } from 'node:fs/promises';
import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { notFound } from '../../lib/errors';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as files from './files.service';

export const getInput = { params: idParamsSchema };

/** Sends the file (≤ 10 MB, so read whole) under its uploaded name, safely quoted. */
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const { file, absolutePath } = await files.forReading(params.id, actorOf(res));
  const bytes = await readFile(absolutePath).catch((err: unknown) => {
    throw err instanceof Error && 'code' in err && err.code === 'ENOENT' ? notFound('File') : err;
  });
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
  res.end(bytes);
}
