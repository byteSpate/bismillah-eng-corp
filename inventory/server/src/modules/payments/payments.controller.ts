import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { createPaymentSchema, paymentListQuerySchema, supplierDuesQuerySchema } from '@shared/schemas/payments';
import { voidInputSchema } from '@shared/schemas/purchases';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { paymentPdf } from './payment-pdf';
import * as payments from './payments.service';

export const listInput = { query: paymentListQuerySchema };
export const duesInput = { query: supplierDuesQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createPaymentSchema };
export const voidInput = { params: idParamsSchema, body: voidInputSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await payments.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function dues(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, duesInput);
  sendOk(res, await payments.dues(query.supplierId));
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await payments.get(params.id));
}
export async function pdf(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await payments.get(params.id);
  const file = await paymentPdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${view.paymentNo}.pdf"`);
  res.end(file);
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await payments.create(body, actorOf(res)), 201);
}
export async function voidOne(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, voidInput);
  sendOk(res, await payments.voidPayment(params.id, body, actorOf(res)));
}
