import type { Request, Response } from 'express';
import { idParamsSchema } from '@shared/schemas/common';
import { createDamageSchema, damageListQuerySchema, damageReportQuerySchema, restoreDamageSchema, writeOffDamageSchema } from '@shared/schemas/damages';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { inputOf } from '../../middlewares/validate';
import { damageReportPdf } from './damage-pdf';
import * as damages from './damages.service';

export const listInput = { query: damageListQuerySchema };
export const reportInput = { query: damageReportQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: createDamageSchema };
export const writeOffInput = { params: idParamsSchema, body: writeOffDamageSchema };
export const restoreInput = { params: idParamsSchema, body: restoreDamageSchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await damages.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function reportPdf(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, reportInput);
  const file = await damageReportPdf(await damages.reportRows(query), query);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="damage-report.pdf"');
  res.end(file);
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await damages.get(params.id));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await damages.report(body, actorOf(res)), 201);
}
export async function writeOff(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, writeOffInput);
  sendOk(res, await damages.writeOff(params.id, body, actorOf(res)));
}
export async function restore(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, restoreInput);
  sendOk(res, await damages.restore(params.id, body, actorOf(res)));
}
