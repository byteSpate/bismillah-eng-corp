import type { Request, Response } from 'express';
import {
  approveBulkSchema,
  attendanceExportQuerySchema,
  attendanceListQuerySchema,
  attendanceReportQuerySchema,
  correctAttendanceSchema,
  createAttendanceSchema,
  rejectAttendanceSchema,
} from '@shared/schemas/attendance';
import { idParamsSchema } from '@shared/schemas/common';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import * as attendance from './attendance.service';
import { report, reportPdf, sendReportXlsx } from './attendance-report';

export const noInput = {};
export const listInput = { query: attendanceListQuerySchema };
export const idInput = { params: idParamsSchema };
export const rejectInput = { params: idParamsSchema, body: rejectAttendanceSchema };
export const bulkInput = { body: approveBulkSchema };
export const correctInput = { params: idParamsSchema, body: correctAttendanceSchema };
export const createInput = { body: createAttendanceSchema };
export const reportInput = { query: attendanceReportQuerySchema };
export const exportInput = { query: attendanceExportQuerySchema };

const ipOf = (req: Request): string | null => req.ip ?? null;

export async function today(_req: Request, res: Response): Promise<void> {
  sendOk(res, await attendance.today(actorOf(res)));
}
export async function checkIn(req: Request, res: Response): Promise<void> {
  sendOk(res, await attendance.checkIn(actorOf(res), ipOf(req)));
}
export async function checkOut(req: Request, res: Response): Promise<void> {
  sendOk(res, await attendance.checkOut(actorOf(res), ipOf(req)));
}
export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total, page, limit } = await attendance.list(query, actorOf(res));
  sendList(res, rows, { page, limit, total });
}
export async function approve(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, idInput);
  sendOk(res, await attendance.approve(params.id, actorOf(res)));
}
export async function reject(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, rejectInput);
  sendOk(res, await attendance.reject(params.id, body.note, actorOf(res)));
}
export async function approveBulk(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, bulkInput);
  sendOk(res, await attendance.approveBulk(body, actorOf(res)));
}
export async function correct(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, correctInput);
  sendOk(res, await attendance.correct(params.id, body, actorOf(res)));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await attendance.create(body, actorOf(res)), 201);
}
export async function monthReport(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, reportInput);
  sendOk(res, await report(query.month, actorOf(res)));
}
export async function monthExport(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, exportInput);
  const r = await report(query.month, actorOf(res));
  if (query.format === 'xlsx') {
    await sendReportXlsx(res, r);
    return;
  }
  const file = await reportPdf(r);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="attendance-${r.month}.pdf"`);
  res.end(file);
}
