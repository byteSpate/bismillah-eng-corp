import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { createSaleSchema, saleListQuerySchema, saleVoidInputSchema } from '@shared/schemas/sales';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { salePdf } from './sale-pdf';
import * as sales from './sales.service';

export const listInput = { query: saleListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createSaleSchema };
export const voidInput = { params: idParamsSchema, body: saleVoidInputSchema };
export const noInput = {};

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await sales.list(query, actorOf(res));
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await sales.get(params.id, actorOf(res)));
}
export async function pdf(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await sales.get(params.id, actorOf(res));
  const file = await salePdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${view.saleNo}.pdf"`);
  res.end(file);
}
export async function todaySummary(_req: Request, res: Response): Promise<void> {
  sendOk(res, await sales.todaySummary());
}
export async function posConfig(_req: Request, res: Response): Promise<void> {
  sendOk(res, await sales.posConfig());
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await sales.create(body, actorOf(res)), 201);
}
export async function voidOne(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, voidInput);
  sendOk(res, await sales.voidSale(params.id, body, actorOf(res)));
}
