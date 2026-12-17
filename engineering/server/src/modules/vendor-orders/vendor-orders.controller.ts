import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { createVendorOrderSchema, updateVendorOrderSchema, vendorOrderCancelSchema, vendorOrderListQuerySchema } from '@shared/schemas/vendor-orders';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { vendorOrderPdf } from './vendor-order-pdf';
import * as pos from './vendor-orders.service';

export const listInput = { query: vendorOrderListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createVendorOrderSchema };
export const updateInput = { params: idParamsSchema, body: updateVendorOrderSchema };
export const cancelInput = { params: idParamsSchema, body: vendorOrderCancelSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await pos.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await pos.get(params.id));
}
export async function pdf(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await pos.get(params.id);
  const file = await vendorOrderPdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${view.poNo}.pdf"`);
  res.end(file);
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await pos.create(body, actorOf(res)), 201);
}
export async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateInput);
  sendOk(res, await pos.update(params.id, body, actorOf(res)));
}
export async function issue(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await pos.issue(params.id, actorOf(res)));
}
export async function cancel(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, cancelInput);
  sendOk(res, await pos.cancel(params.id, body, actorOf(res)));
}
