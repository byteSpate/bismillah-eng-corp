import type { Request, Response } from 'express';
import { reportExportQuerySchema, reportParamsSchema, reportRangeSchema } from '@shared/schemas/reports';
import { sendOk } from '../../lib/respond';
import { inputOf } from '../../middlewares/validate';
import { sendReport } from './reports-export';
import { REPORTS } from './reports.service';

export const viewInput = { params: reportParamsSchema, query: reportRangeSchema };
export const exportInput = { params: reportParamsSchema, query: reportExportQuerySchema };

export async function view(req: Request, res: Response): Promise<void> {
  const { params, query } = inputOf(req, viewInput);
  sendOk(res, await REPORTS[params.name](query));
}

export async function download(req: Request, res: Response): Promise<void> {
  const { params, query } = inputOf(req, exportInput);
  await sendReport(res, params.name, { from: query.from, to: query.to }, query.format);
}
