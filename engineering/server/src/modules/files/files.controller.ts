import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as files from './files.service';

export const getInput = { params: idParamsSchema };

/** Sends the file (≤ 10 MB, so read whole) under its uploaded name, safely quoted. */
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const { file, bytes } = await files.forReading(params.id, actorOf(res));
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
  res.end(bytes);
}
