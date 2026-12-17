import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { employeeInputSchema, employeeListQuerySchema, updateEmployeeSchema } from '@shared/schemas/employees';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as employees from './employees.service';

export const listInput = { query: employeeListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: employeeInputSchema };
export const updateInput = { params: idParamsSchema, body: updateEmployeeSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await employees.list(query, actorOf(res));
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await employees.getById(params.id, actorOf(res)));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await employees.create(body, actorOf(res)), 201);
}
export async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateInput);
  sendOk(res, await employees.update(params.id, body, actorOf(res)));
}
