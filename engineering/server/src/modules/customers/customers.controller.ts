import type { Request, Response } from 'express';
import { exportQuerySchema, idParamsSchema, importQuerySchema } from '@shared/schemas/common';
import { CUSTOMER_COLUMNS, customerInputSchema, customerListQuerySchema, updateCustomerSchema } from '@shared/schemas/parties';
import { ledgerQuerySchema } from '@shared/schemas/ledger';
import { sendWorkbook } from '../../lib/excel/workbook';
import { sendList, sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import { uploadedBytes } from '../../middlewares/upload';
import { inputOf } from '../../middlewares/validate';
import { CUSTOMER_EXPORT_COLUMNS, customerExportRows, importCustomers } from './customer-import';
import { ledgerPdf } from '../ledger/ledger-pdf';
import * as ledger from '../ledger/ledger.service';
import * as customers from './customers.service';

export const listInput = { query: customerListQuerySchema };
export const getInput = { params: idParamsSchema };
export const ledgerInput = { params: idParamsSchema, query: ledgerQuerySchema };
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
    query.template === 'true' ? CUSTOMER_EXPORT_COLUMNS.slice(0, Object.keys(CUSTOMER_COLUMNS).length) : CUSTOMER_EXPORT_COLUMNS,
    customerExportRows,
  );
}

/** FR-A4-08 the customer's ledger for a date range, with the balance brought forward. */
export async function ledgerView(req: Request, res: Response): Promise<void> {
  const { params, query } = inputOf(req, ledgerInput);
  sendOk(res, await ledger.statement('CUSTOMER', params.id, query));
}
export async function ledgerFile(req: Request, res: Response): Promise<void> {
  const { params, query } = inputOf(req, ledgerInput);
  const view = await ledger.statement('CUSTOMER', params.id, query);
  const pdf = await ledgerPdf(view);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="statement-${view.party.code}.pdf"`);
  res.end(pdf);
}
