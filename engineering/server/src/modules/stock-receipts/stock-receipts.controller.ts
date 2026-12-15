import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { createStockReceiptSchema, stockReceiptListQuerySchema, stockReceiptVoidSchema } from '@shared/schemas/stock-receipts';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { stockReceiptPdf } from './stock-receipt-pdf';
import * as receipts from './stock-receipts.service';

export const listInput = { query: stockReceiptListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createStockReceiptSchema };
export const voidInput = { params: idParamsSchema, body: stockReceiptVoidSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await receipts.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await receipts.get(params.id));
}
export async function pdf(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await receipts.get(params.id);
  const file = await stockReceiptPdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${view.receiptNo}.pdf"`);
  res.end(file);
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await receipts.create(body, actorOf(res)), 201);
}
export async function voidOne(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, voidInput);
  sendOk(res, await receipts.voidReceipt(params.id, body, actorOf(res)));
}
