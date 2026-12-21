import type { Request, Response } from 'express';
import { holidayInputSchema, holidayListQuerySchema, updateHolidaySchema } from '@shared/schemas/holidays';
import { idParamsSchema } from '@shared/schemas/common';
import { sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as holidays from './holidays.service';

export const listInput = { query: holidayListQuerySchema };
export const createInput = { body: holidayInputSchema };
export const updateInput = { params: idParamsSchema, body: updateHolidaySchema };
export const removeInput = { params: idParamsSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  sendOk(res, await holidays.list(query));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await holidays.create(body, actorOf(res)), 201);
}
export async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateInput);
  sendOk(res, await holidays.update(params.id, body, actorOf(res)));
}
export async function remove(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, removeInput);
  await holidays.remove(params.id, actorOf(res));
  sendOk(res, { id: params.id });
}
