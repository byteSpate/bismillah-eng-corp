import type { Request, Response } from 'express';
import { exportQuerySchema, idParamsSchema, importQuerySchema } from '@shared/schemas/common';
import { SUPPLIER_COLUMNS, supplierInputSchema, supplierListQuerySchema, updateSupplierSchema } from '@shared/schemas/parties';
import { ledgerQuerySchema } from '@shared/schemas/ledger';
import { sendWorkbook } from '../../lib/excel/workbook';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { uploadedBytes } from '../../middlewares/upload';
import { inputOf } from '../../middlewares/validate';
import { SUPPLIER_EXPORT_COLUMNS, importSuppliers, supplierExportRows } from './supplier-import';
import * as ledger from '../ledger/ledger.service';
import * as suppliers from './suppliers.service';

export const listInput = { query: supplierListQuerySchema };
export const getInput = { params: idParamsSchema };
export const ledgerInput = { params: idParamsSchema, query: ledgerQuerySchema };
export const createInput = { body: supplierInputSchema };
export const updateInput = { params: idParamsSchema, body: updateSupplierSchema };
export const importInput = { query: importQuerySchema };
export const exportInput = { query: exportQuerySchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await suppliers.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await suppliers.getById(params.id));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await suppliers.create(body, actorOf(res)), 201);
}
export async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateInput);
  sendOk(res, await suppliers.update(params.id, body, actorOf(res)));
}
export async function importFile(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, importInput);
  sendOk(res, await importSuppliers(uploadedBytes(req), query.commit === 'true', actorOf(res)));
}
export async function exportFile(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, exportInput);
  await sendWorkbook(
    res,
    { name: 'suppliers', sheet: 'Suppliers', template: query.template === 'true' },
    query.template === 'true' ? SUPPLIER_EXPORT_COLUMNS.slice(0, Object.keys(SUPPLIER_COLUMNS).length) : SUPPLIER_EXPORT_COLUMNS,
    supplierExportRows,
  );
}

/** FR-A3-05 the supplier's ledger for a date range, with the balance brought forward. */
export async function ledgerView(req: Request, res: Response): Promise<void> {
  const { params, query } = inputOf(req, ledgerInput);
  sendOk(res, await ledger.statement('SUPPLIER', params.id, query));
}
