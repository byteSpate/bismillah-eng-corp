import type { Request, Response } from 'express';
import { exportQuerySchema, idParamsSchema, importQuerySchema } from '@shared/schemas/common';
import { customerInputSchema, customerListQuerySchema, updateCustomerSchema } from '@shared/schemas/parties';
import { sendWorkbook } from '../../lib/excel/workbook';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { uploadedBytes } from '../../middlewares/upload';
import { inputOf } from '../../middlewares/validate';
import { CUSTOMER_EXPORT_COLUMNS, customerExportRows, importCustomers } from './customer-import';
import * as customers from './customers.service';

export const listInput = { query: customerListQuerySchema };
export const getInput = { params: idParamsSchema };
export const createInput = { body: customerInputSchema };
export const updateInput = { params: idParamsSchema, body: updateCustomerSchema };
export const importInput = { query: importQuerySchema };
export const exportInput = { query: exportQuerySchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await customers.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
export async function get(req: Request, res: Response): Promise<void> {
  const { params } = inputOf(req, getInput);
  sendOk(res, await customers.getById(params.id));
}
export async function create(req: Request, res: Response): Promise<void> {
  const { body } = inputOf(req, createInput);
  sendOk(res, await customers.create(body, actorOf(res)), 201);
}
export async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = inputOf(req, updateInput);
  sendOk(res, await customers.update(params.id, body, actorOf(res)));
}
export async function importFile(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, importInput);
  sendOk(res, await importCustomers(uploadedBytes(req), query.commit === 'true', actorOf(res)));
}
export async function exportFile(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, exportInput);
  await sendWorkbook(
    res,
    { name: 'customers', sheet: 'Customers', template: query.template === 'true' },
    query.template === 'true' ? CUSTOMER_EXPORT_COLUMNS.slice(0, 9) : CUSTOMER_EXPORT_COLUMNS,
    customerExportRows,
  );
}
