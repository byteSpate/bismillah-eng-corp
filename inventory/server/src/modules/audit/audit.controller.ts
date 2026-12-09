import type { Request, Response } from 'express';
import { auditLogQuerySchema } from '@shared/schemas/audit';
import { sendList } from '../../lib/respond';
import { inputOf } from '../../middlewares/validate';
import * as audit from './audit.service';

export const listInput = { query: auditLogQuerySchema };

export async function list(req: Request, res: Response): Promise<void> {
  const { query } = inputOf(req, listInput);
  const { rows, total } = await audit.list(query);
  sendList(res, rows, { page: query.page, limit: query.limit, total });
}
