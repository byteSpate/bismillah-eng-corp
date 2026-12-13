import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import type { Permission } from '@shared/permissions';
import { customerDuesQuerySchema, paymentInputSchema, paymentListQuerySchema, supplierDuesQuerySchema } from '@shared/schemas/payments';
import { voidInputSchema } from '@shared/schemas/purchases';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf, authOf } from '../../middlewares/authenticate';
import { forbidden } from '../../lib/errors';
import { inputOf } from '../../middlewares/validate';
import { paymentPdf } from './payment-pdf';
import * as payments from './payments.service';

export const listInput = { query: paymentListQuerySchema };
export const duesInput = { query: supplierDuesQuerySchema };
export const customerDuesInput = { query: customerDuesQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: paymentInputSchema };
export const voidInput = { params: idParamsSchema, body: voidInputSchema };

/**
 * The routes need `payments.in` (A M S); supplier vouchers (OUT) also need `payments.out` (A M),
 * so Showroom staff see and take money receipts only (trd.md §6.4).
 */
function requireFor(res: Response, direction: 'IN' | 'OUT'): void {
  const needed: Permission = direction === 'OUT' ? 'payments.out' : 'payments.in';
  if (!authOf(res).permissions.includes(needed)) throw forbidden();
}

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  requireFor(res, query.direction);
  const { rows, total } = await payments.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function dues(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, duesInput);
  sendOk(res, await payments.dues(query.supplierId));
}
export async function customerDues(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, customerDuesInput);
  sendOk(res, await payments.customerDues(query.customerId));
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await payments.get(params.id);
  requireFor(res, view.direction);
  sendOk(res, view);
}
export async function pdf(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  const view = await payments.get(params.id);
  requireFor(res, view.direction);
  const file = await paymentPdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${view.paymentNo}.pdf"`);
  res.end(file);
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  requireFor(res, body.direction);
  sendOk(res, await payments.record(body, actorOf(res)), 201);
}
export async function voidOne(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, voidInput);
  sendOk(res, await payments.voidPayment(params.id, body, actorOf(res)));
}
