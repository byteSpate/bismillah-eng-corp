import type { Request, Response } from 'express';
import { exportQuerySchema, importQuerySchema } from '@shared/schemas/common';
import { openingChangeSchema, openingLineListQuerySchema, putOpeningLinesSchema, updateOpeningSchema } from '@shared/schemas/opening';
import { sendWorkbook } from '../../lib/excel/workbook';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { uploadedBytes } from '../../middlewares/upload';
import { inputOf } from '../../middlewares/validate';
import { OPENING_EXPORT_COLUMNS, OPENING_TEMPLATE_COLUMNS, importOpening, openingExportRows } from './opening-import';
import * as opening from './opening.service';

export const getInput = {};
export const updateInput = { body: updateOpeningSchema };
export const linesInput = { query: openingLineListQuerySchema };
export const putLinesInput = { body: putOpeningLinesSchema };
export const lockInput = {};
export const changeInput = { body: openingChangeSchema };
export const importInput = { query: importQuerySchema };
export const exportInput = { query: exportQuerySchema };

export async function get(_req: Request, res: Response): Promise<void> {
  sendOk(res, await opening.view());
}
export async function update(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, updateInput);
  sendOk(res, await opening.updateDate(body.asOfDate, actorOf(res)));
}
export async function lines(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, linesInput);
  const { rows, total } = await opening.listLines(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function putLines(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, putLinesInput);
  sendOk(res, await opening.putLines(body, actorOf(res)));
}
export async function lock(_req: Request, res: Response): Promise<void> {
  sendOk(res, await opening.lock(actorOf(res)));
}
export async function change(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, changeInput);
  sendOk(res, await opening.change(body, actorOf(res)));
}
export async function importFile(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, importInput);
  sendOk(res, await importOpening(uploadedBytes(req), query.commit === 'true', actorOf(res)));
}
export async function exportFile(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, exportInput);
  const template = query.template === 'true';
  await sendWorkbook(res, { name: 'opening-stock', sheet: 'Opening stock', template }, template ? OPENING_TEMPLATE_COLUMNS : OPENING_EXPORT_COLUMNS, openingExportRows);
}
