import type { Request, Response } from 'express';
import { createStockAdjustmentSchema, stockAdjustmentListQuerySchema } from '@shared/schemas/adjustments';
import { idParamsSchema } from '@shared/schemas/common';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as adjustments from './stock-adjustments.service';

export const listInput = { query: stockAdjustmentListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createStockAdjustmentSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await adjustments.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await adjustments.get(params.id));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await adjustments.create(body, actorOf(res)), 201);
}
