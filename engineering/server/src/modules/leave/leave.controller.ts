import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import {
  decideLeaveSchema,
  leaveBalanceQuerySchema,
  leaveCalendarQuerySchema,
  leaveListQuerySchema,
  leavePreviewQuerySchema,
  leaveRequestInputSchema,
  updateLeaveTypeSchema,
} from '@shared/schemas/leave';
import { AppError } from '../../lib/errors';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as leave from './leave.service';

export const noInput = {};
export const updateTypeInput = { params: idParamsSchema, body: updateLeaveTypeSchema };
export const balanceInput = { query: leaveBalanceQuerySchema };
export const previewInput = { query: leavePreviewQuerySchema };
export const applyInput = { body: leaveRequestInputSchema };
export const listInput = { query: leaveListQuerySchema };
export const idInput = { params: idParamsSchema };
export const rejectInput = { params: idParamsSchema, body: decideLeaveSchema };
export const calendarInput = { query: leaveCalendarQuerySchema };

export async function listTypes(_req: Request, res: Response): Promise<void> {
  sendOk(res, await leave.listTypes());
}
export async function updateType(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateTypeInput);
  sendOk(res, await leave.updateType(params.id, body, actorOf(res)));
}
export async function myBalances(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, balanceInput);
  sendOk(res, await leave.myBalances(actorOf(res), query.year));
}
export async function balances(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, balanceInput);
  if (!query.employeeId)
    throw new AppError('VALIDATION_FAILED', 'Pick an employee.', [
      { path: 'employeeId', message: 'Pick an employee' },
    ]);
  sendOk(res, await leave.balances(query.employeeId, actorOf(res), query.year));
}
export async function preview(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, previewInput);
  sendOk(res, await leave.preview(actorOf(res), query));
}
export async function apply(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, applyInput);
  sendOk(res, await leave.apply(body, actorOf(res)), 201);
}
export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total, page, limit } = await leave.list(query, actorOf(res));
  sendList(res, rows, { page, limit, total });
}
export async function approve(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, idInput);
  sendOk(res, await leave.approve(params.id, actorOf(res)));
}
export async function reject(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, rejectInput);
  sendOk(res, await leave.reject(params.id, body.note, actorOf(res)));
}
export async function cancel(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, idInput);
  sendOk(res, await leave.cancel(params.id, actorOf(res)));
}
export async function calendar(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, calendarInput);
  sendOk(res, await leave.calendar(query.month, actorOf(res)));
}
