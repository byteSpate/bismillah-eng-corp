import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { createUserSchema, updateUserSchema, userListQuerySchema } from '@shared/schemas/users';
import { sendList, sendOk } from '../../lib/respond';
import { authOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as users from './users.service';

export const listInput = { query: userListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createUserSchema };
export const updateInput = { params: idParamsSchema, body: updateUserSchema };
export const resetInput = { params: idParamsSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await users.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await users.getById(params.id));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await users.create(body, authOf(res).userId), 201);
}
export async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateInput);
  sendOk(res, await users.update(params.id, body, authOf(res).userId));
}
export async function resetPassword(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, resetInput);
  sendOk(res, await users.resetPassword(params.id, authOf(res).userId));
}
