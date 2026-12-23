import type { Request, Response } from 'express';
import { z } from 'zod';
import { settingKeyParamsSchema } from '@shared/schemas/settings';
import { AppError } from '../../lib/errors';
import { sendOk } from '../../lib/respond';
import { actorOf, authOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as settings from './settings.service';

export const getInput = { params: settingKeyParamsSchema };
// The value is checked against the key's own schema in the service.
export const putInput = { params: settingKeyParamsSchema, body: z.object({ value: z.unknown() }) };
/** The file itself is checked by uploadOne and the service. */
export const logoInput = {};

export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await settings.get(params.key));
}
export async function put(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, putInput);
  sendOk(res, await settings.put(params.key, body.value, authOf(res).userId));
}
export async function uploadLogo(req: Request, res: Response): Promise<void> {
  if (!req.file) throw new AppError('VALIDATION_FAILED', 'Choose a file to upload.');
  sendOk(res, await settings.uploadLogo(req.file, actorOf(res)));
}
