import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { createSupplierReturnSchema, settleSupplierReturnSchema, supplierReturnListQuerySchema, supplierReturnVoidSchema } from '@shared/schemas/supplier-returns';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { supplierReturnPdf } from './supplier-return-pdf';
import * as returns from './supplier-returns.service';

export const listInput = { query: supplierReturnListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createSupplierReturnSchema };
export const settleInput = { params: idParamsSchema, body: settleSupplierReturnSchema };
export const voidInput = { params: idParamsSchema, body: supplierReturnVoidSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await returns.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await returns.get(params.id));
}
export async function pdf(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await returns.get(params.id);
  const file = await supplierReturnPdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${view.returnNo}.pdf"`);
  res.end(file);
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await returns.create(body, actorOf(res)), 201);
}
export async function replacements(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, settleInput);
  sendOk(res, await returns.receiveReplacements(params.id, body, actorOf(res)));
}
export async function credit(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, settleInput);
  sendOk(res, await returns.switchToCredit(params.id, body, actorOf(res)));
}
export async function voidOne(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, voidInput);
  sendOk(res, await returns.voidReturn(params.id, body, actorOf(res)));
}
