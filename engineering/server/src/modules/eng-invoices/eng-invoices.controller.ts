import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { createEngInvoiceSchema, engInvoiceListQuerySchema, engInvoiceVoidSchema } from '@shared/schemas/eng-invoices';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { engInvoicePdf } from './eng-invoice-pdf';
import * as invoices from './eng-invoices.service';

export const listInput = { query: engInvoiceListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createEngInvoiceSchema };
export const voidInput = { params: idParamsSchema, body: engInvoiceVoidSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await invoices.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await invoices.get(params.id));
}
export async function pdf(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await invoices.get(params.id);
  const file = await engInvoicePdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${view.invoiceNo}.pdf"`);
  res.end(file);
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await invoices.create(body, actorOf(res)), 201);
}
export async function voidOne(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, voidInput);
  sendOk(res, await invoices.voidInvoice(params.id, body, actorOf(res)));
}
