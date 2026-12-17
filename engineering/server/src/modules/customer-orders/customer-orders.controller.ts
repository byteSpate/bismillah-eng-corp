import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { createCustomerOrderSchema, customerOrderListQuerySchema, updateCustomerOrderSchema } from '@shared/schemas/customer-orders';
import { AppError } from '../../lib/errors';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { customerOrderPdf } from './customer-order-pdf';
import * as orders from './customer-orders.service';

export const listInput = { query: customerOrderListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createCustomerOrderSchema };
export const updateInput = { params: idParamsSchema, body: updateCustomerOrderSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await orders.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await orders.get(params.id));
}
export async function pdf(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await orders.get(params.id);
  const file = await customerOrderPdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${view.orderNo}.pdf"`);
  res.end(file);
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await orders.create(body, actorOf(res)), 201);
}
export async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateInput);
  sendOk(res, await orders.update(params.id, body, actorOf(res)));
}
export async function attach(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  if (!req.file) throw new AppError('VALIDATION_FAILED', 'Choose a file to upload.');
  sendOk(res, await orders.addAttachment(params.id, req.file, actorOf(res)), 201);
}
