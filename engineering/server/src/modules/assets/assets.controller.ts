import type { Request, Response } from 'express';
import { assetInputSchema, assetListQuerySchema, assignAssetSchema, returnAssetSchema, updateAssetSchema, ASSET_COLUMNS } from '@shared/schemas/assets';
import { exportQuerySchema, idParamsSchema, importQuerySchema } from '@shared/schemas/common';
import { sendWorkbook } from '../../lib/excel/workbook';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { uploadedBytes } from '../../middlewares/upload';
import { inputOf } from '../../middlewares/validate';
import { ASSET_EXPORT_COLUMNS, assetExportRows, importAssets } from './asset-import';
import * as assets from './assets.service';

export const listInput = { query: assetListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: assetInputSchema };
export const updateInput = { params: idParamsSchema, body: updateAssetSchema };
export const assignInput = { params: idParamsSchema, body: assignAssetSchema };
export const returnInput = { params: idParamsSchema, body: returnAssetSchema };
export const importInput = { query: importQuerySchema };
export const exportInput = { query: exportQuerySchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await assets.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await assets.get(params.id));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await assets.create(body, actorOf(res)), 201);
}
export async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateInput);
  sendOk(res, await assets.update(params.id, body, actorOf(res)));
}
export async function assign(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, assignInput);
  sendOk(res, await assets.assign(params.id, body, actorOf(res)));
}
export async function giveBack(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, returnInput);
  sendOk(res, await assets.giveBack(params.id, body, actorOf(res)));
}
export async function importFile(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, importInput);
  sendOk(res, await importAssets(uploadedBytes(req), query.commit === 'true', actorOf(res)));
}
export async function exportFile(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, exportInput);
  const template = query.template === 'true';
  await sendWorkbook(res, { name: 'assets', sheet: 'Assets', template }, template ? ASSET_EXPORT_COLUMNS.slice(0, Object.keys(ASSET_COLUMNS).length) : ASSET_EXPORT_COLUMNS, assetExportRows);
}
