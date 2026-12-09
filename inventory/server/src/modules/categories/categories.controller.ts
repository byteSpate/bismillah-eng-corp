import type { Request, Response } from 'express';
import { categoryInputSchema, masterListQuerySchema, updateCategorySchema } from '@shared/schemas/catalog';
import { idParamsSchema } from '@shared/schemas/common';
import { sendNoContent, sendOk } from '../../lib/respond';
import { authOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as categories from './categories.service';

export const listInput = { query: masterListQuerySchema };
export const createInput = { body: categoryInputSchema };
export const updateInput = { params: idParamsSchema, body: updateCategorySchema };
export const removeInput = { params: idParamsSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  sendOk(res, await categories.list(query));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await categories.create(body, authOf(res).userId), 201);
}
export async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateInput);
  sendOk(res, await categories.update(params.id, body, authOf(res).userId));
}
export async function remove(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, removeInput);
  await categories.remove(params.id, authOf(res).userId);
  sendNoContent(res);
}
