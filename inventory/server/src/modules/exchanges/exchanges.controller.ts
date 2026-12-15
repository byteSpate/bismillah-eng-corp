import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { createExchangeSchema, exchangeListQuerySchema, exchangeVoidInputSchema, returnableQuerySchema } from '@shared/schemas/exchanges';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { exchangePdf } from './exchange-pdf';
import * as exchanges from './exchanges.service';

export const listInput = { query: exchangeListQuerySchema };
export const returnableInput = { query: returnableQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createExchangeSchema };
export const voidInput = { params: idParamsSchema, body: exchangeVoidInputSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await exchanges.list(query, actorOf(res));
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function returnable(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, returnableInput);
  sendOk(res, await exchanges.returnable(query.q));
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await exchanges.get(params.id, actorOf(res)));
}
export async function pdf(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await exchanges.get(params.id, actorOf(res));
  const file = await exchangePdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${view.exchangeNo}.pdf"`);
  res.end(file);
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await exchanges.create(body, actorOf(res)), 201);
}
export async function voidOne(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, voidInput);
  sendOk(res, await exchanges.voidExchange(params.id, body, actorOf(res)));
}
