import type { Request, Response } from 'express';
import {
  adjustLineSchema,
  employeeParamsSchema,
  lineParamsSchema,
  markPaidSchema,
  openRunSchema,
  runParamsSchema,
  salaryStructureInputSchema,
} from '@shared/schemas/payroll';
import { sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { paySheetPdf, payslipsPdf, sendRunXlsx } from './payroll-files';
import * as payroll from './payroll.service';

export const noInput = {};
export const employeeInput = { params: employeeParamsSchema };
export const putStructureInput = { params: employeeParamsSchema, body: salaryStructureInputSchema };
export const openInput = { body: openRunSchema };
export const runInput = { params: runParamsSchema };
export const adjustInput = { params: lineParamsSchema, body: adjustLineSchema };
export const markPaidInput = { params: runParamsSchema, body: markPaidSchema };

export async function listStructures(_req: Request, res: Response): Promise<void> {
  sendOk(res, await payroll.listStructures());
}
export async function getStructure(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, employeeInput);
  sendOk(res, await payroll.getStructure(params.employeeId));
}
export async function putStructure(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, putStructureInput);
  sendOk(res, await payroll.putStructure(params.employeeId, body, actorOf(res)));
}
export async function listRuns(_req: Request, res: Response): Promise<void> {
  sendOk(res, await payroll.listRuns());
}
export async function openRun(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, openInput);
  sendOk(res, await payroll.openRun(body.month, actorOf(res)), 201);
}
export async function getRun(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, runInput);
  sendOk(res, await payroll.getRun(params.id));
}
export async function adjustLine(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, adjustInput);
  sendOk(res, await payroll.adjustLine(params.id, params.employeeId, body, actorOf(res)));
}
export async function regenerate(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, runInput);
  sendOk(res, await payroll.regenerate(params.id, actorOf(res)));
}
export async function approve(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, runInput);
  sendOk(res, await payroll.approve(params.id, actorOf(res)));
}
export async function markPaid(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, markPaidInput);
  sendOk(res, await payroll.markPaid(params.id, body, actorOf(res)));
}

async function sendPdf(res: Response, file: Buffer, name: string): Promise<void> {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(file);
  return Promise.resolve();
}
export async function paySheet(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, runInput);
  const run = await payroll.getRun(params.id);
  await sendPdf(res, await paySheetPdf(run), `pay-sheet-${run.month}.pdf`);
}
export async function payslips(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, runInput);
  const run = await payroll.getRun(params.id);
  await sendPdf(res, await payslipsPdf(run), `payslips-${run.month}.pdf`);
}
export async function exportXlsx(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, runInput);
  res.setHeader('Cache-Control', 'no-store');
  await sendRunXlsx(res, await payroll.getRun(params.id));
}
