import type { Request, Response } from 'express';
import { unitInputSchema, masterListQuerySchema, updateUnitSchema } from '@shared/schemas/catalog';
import { idParamsSchema } from '@shared/schemas/common';
import { sendNoContent, sendOk } from '../../lib/respond';
import { authOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as units from './units.service';

export const listInput = { query: masterListQuerySchema };
export const createInput = { body: unitInputSchema };
export const updateInput = { params: idParamsSchema, body: updateUnitSchema };
export const removeInput = { params: idParamsSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  sendOk(res, await units.list(query));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await units.create(body, authOf(res).userId), 201);
}
export async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateInput);
  sendOk(res, await units.update(params.id, body, authOf(res).userId));
}
export async function remove(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, removeInput);
  await units.remove(params.id, authOf(res).userId);
  sendNoContent(res);
}
