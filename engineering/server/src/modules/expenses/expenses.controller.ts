import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import {
  categoryInputSchema,
  categoryUpdateSchema,
  expenseInputSchema,
  expenseListQuerySchema,
  expenseVoidSchema,
} from '@shared/schemas/expenses';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as expenses from './expenses.service';

export const noInput = {};
export const createCategoryInput = { body: categoryInputSchema };
export const updateCategoryInput = { params: idParamsSchema, body: categoryUpdateSchema };
export const listInput = { query: expenseListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: expenseInputSchema };
export const voidInput = { params: idParamsSchema, body: expenseVoidSchema };

export async function listCategories(_req: Request, res: Response): Promise<void> {
  sendOk(res, await expenses.listCategories());
}
export async function createCategory(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createCategoryInput);
  sendOk(res, await expenses.createCategory(body, actorOf(res)), 201);
}
export async function updateCategory(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateCategoryInput);
  sendOk(res, await expenses.updateCategory(params.id, body, actorOf(res)));
}
export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await expenses.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await expenses.get(params.id));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await expenses.record(body, actorOf(res)), 201);
}
export async function voidOne(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, voidInput);
  sendOk(res, await expenses.voidExpense(params.id, body, actorOf(res)));
}
