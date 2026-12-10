import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  productImportQuerySchema,
  productInputSchema,
  productListQuerySchema,
  productLookupQuerySchema,
  updateProductSchema,
} from '@shared/schemas/catalog';
import { idParamsSchema } from '@shared/schemas/common';
import { movementListQuerySchema } from '@shared/schemas/stock';
import { can } from '@shared/permissions';
import { writeWorkbook } from '../../lib/excel/workbook';
import { sendList, sendOk } from '../../lib/respond';
import { authOf } from '../../middlewares/authenticate';
import { uploadedBytes } from '../../middlewares/upload';
import { inputOf } from '../../middlewares/validate';
import { EXPORT_COLUMNS, exportRows, importProducts } from './product-import';
import * as stock from '../stock/stock.service';
import * as products from './products.service';

export const listInput = { query: productListQuerySchema };
export const lookupInput = { query: productLookupQuerySchema };
export const getInput = { params: idParamsSchema };
export const movementsInput = { params: idParamsSchema, query: movementListQuerySchema };
export const createInput = { body: productInputSchema };
export const updateInput = { params: idParamsSchema, body: updateProductSchema };
export const importInput = { query: productImportQuerySchema };
export const exportInput = { query: z.object({ template: z.enum(['true']).optional() }) };

/** Cost fields go only to roles that manage products (Showroom staff can't). */
function viewerOf(res: Response): products.Viewer {
  return { showCost: can(authOf(res).role, 'products.write') };
}

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await products.list(query, viewerOf(res));
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function lookup(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, lookupInput);
  sendOk(res, await products.lookup(query));
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await products.getById(params.id, viewerOf(res)));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await products.create(body, authOf(res).userId), 201);
}
export async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateInput);
  sendOk(res, await products.update(params.id, body, authOf(res).userId));
}
export async function importFile(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, importInput);
  sendOk(res, await importProducts(uploadedBytes(req), query.commit === 'true', authOf(res).userId));
}
export async function exportFile(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, exportInput);
  const template = query.template === 'true';
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${template ? 'products-template' : 'products'}.xlsx"`,
  );
  await writeWorkbook(res, [
    {
      name: 'Products',
      columns: template ? EXPORT_COLUMNS.slice(0, 8) : EXPORT_COLUMNS,
      rows: template ? [] : exportRows(),
    },
  ]);
  res.end();
}

/** FR-A7-02 stock history, newest first. Shows unit cost, so Admin and Manager only. */
export async function movements(req: Request, res: Response): Promise<void> {
  const { params, query } = inputOf(req, movementsInput);
  const { rows, total } = await stock.history(params.id, query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
