import type { Request, Response } from 'express';
import { z } from 'zod';
import { settingKeyParamsSchema } from '@shared/schemas/settings';
import { sendOk } from '../../lib/respond';
import { authOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as settings from './settings.service';

export const getInput = { params: settingKeyParamsSchema };
// The value is checked against the key's own schema in the service.
export const putInput = { params: settingKeyParamsSchema, body: z.object({ value: z.unknown() }) };

export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await settings.get(params.key));
}
export async function put(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, putInput);
  sendOk(res, await settings.put(params.key, body.value, authOf(res).userId));
}
