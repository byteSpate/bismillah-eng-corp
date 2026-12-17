import type { Request, Response } from 'express';
import { billListQuerySchema, billVoidSchema, createBillSchema } from '@shared/schemas/bills';
import { idParamsSchema } from '@shared/schemas/common';
import { AppError } from '../../lib/errors';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { billPdf } from './bill-pdf';
import * as bills from './bills.service';

export const listInput = { query: billListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createBillSchema };
export const voidInput = { params: idParamsSchema, body: billVoidSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await bills.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await bills.get(params.id));
}
export async function pdf(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await bills.get(params.id);
  const file = await billPdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${view.billNo}.pdf"`);
  res.end(file);
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await bills.create(body, actorOf(res)), 201);
}
export async function voidOne(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, voidInput);
  sendOk(res, await bills.voidBill(params.id, body, actorOf(res)));
}
export async function attach(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  if (!req.file) throw new AppError('VALIDATION_FAILED', 'Choose a file to upload.');
  sendOk(res, await bills.addAttachment(params.id, req.file, actorOf(res)), 201);
}
