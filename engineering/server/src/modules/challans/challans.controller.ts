import type { Request, Response } from 'express';
import { challanListQuerySchema, challanVoidSchema, createChallanSchema } from '@shared/schemas/challans';
import { idParamsSchema } from '@shared/schemas/common';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { challanPdf } from './challan-pdf';
import * as challans from './challans.service';

export const listInput = { query: challanListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createChallanSchema };
export const voidInput = { params: idParamsSchema, body: challanVoidSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await challans.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await challans.get(params.id));
}
export async function pdf(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await challans.get(params.id);
  const file = await challanPdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${view.challanNo}.pdf"`);
  res.end(file);
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await challans.create(body, actorOf(res)), 201);
}
export async function voidOne(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, voidInput);
  sendOk(res, await challans.voidChallan(params.id, body, actorOf(res)));
}
