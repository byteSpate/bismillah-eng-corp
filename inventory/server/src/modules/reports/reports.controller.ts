import type { Request, Response } from 'express';
import {
  dailyExportQuerySchema,
  dailyQuerySchema,
  reportExportQuerySchema,
  reportParamsSchema,
  reportRangeSchema,
} from '@shared/schemas/reports';
import { sendOk } from '../../lib/respond';
import { inputOf } from '../../middlewares/validate';
import { sendDaily, sendReport } from './reports-export';
import { REPORTS, daily as dailyReport } from './reports.service';

export const viewInput = { params: reportParamsSchema, query: reportRangeSchema };
export const exportInput = { params: reportParamsSchema, query: reportExportQuerySchema };
export const dailyInput = { query: dailyQuerySchema };
export const dailyExportInput = { query: dailyExportQuerySchema };

export async function view(req: Request, res: Response): Promise<void> {
  const { params, query } = inputOf(req, viewInput);
  sendOk(res, await REPORTS[params.name](query));
}

export async function download(req: Request, res: Response): Promise<void> {
  const { params, query } = inputOf(req, exportInput);
  await sendReport(res, params.name, { from: query.from, to: query.to }, query.format);
}

export async function daily(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, dailyInput);
  sendOk(res, await dailyReport(query.date));
}

export async function dailyDownload(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, dailyExportInput);
  await sendDaily(res, query.date, query.format);
}
