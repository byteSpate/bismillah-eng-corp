import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { approveRefundSchema, createRefundSchema, refundListQuerySchema, rejectRefundSchema } from '@shared/schemas/refunds';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as refunds from './refunds.service';

export const listInput = { query: refundListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createRefundSchema };
export const approveInput = { params: idParamsSchema, body: approveRefundSchema };
export const rejectInput = { params: idParamsSchema, body: rejectRefundSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await refunds.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await refunds.get(params.id));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await refunds.request(body, actorOf(res)), 201);
}
export async function approve(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, approveInput);
  sendOk(res, await refunds.approve(params.id, body, actorOf(res)));
}
export async function reject(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, rejectInput);
  sendOk(res, await refunds.reject(params.id, body, actorOf(res)));
}
