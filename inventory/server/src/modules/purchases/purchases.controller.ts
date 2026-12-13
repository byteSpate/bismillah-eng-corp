import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { createPurchaseSchema, pendingListQuerySchema, purchaseListQuerySchema, receiptInputSchema, voidInputSchema } from '@shared/schemas/purchases';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { purchasePdf } from './purchase-pdf';
import * as purchases from './purchases.service';

export const listInput = { query: purchaseListQuerySchema };
export const pendingInput = { query: pendingListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createPurchaseSchema };
export const receiveInput = { params: idParamsSchema, body: receiptInputSchema };
export const voidInput = { params: idParamsSchema, body: voidInputSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await purchases.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function pending(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, pendingInput);
  const { rows, total } = await purchases.pending(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await purchases.get(params.id));
}
export async function pdf(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await purchases.get(params.id);
  const file = await purchasePdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${view.purchaseNo}.pdf"`);
  res.end(file);
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await purchases.create(body, actorOf(res)), 201);
}
export async function receive(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, receiveInput);
  sendOk(res, await purchases.receive(params.id, body, actorOf(res)), 201);
}
export async function voidOne(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, voidInput);
  sendOk(res, await purchases.voidPurchase(params.id, body, actorOf(res)));
}
