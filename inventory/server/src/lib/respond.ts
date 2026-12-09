import type { Response } from 'express';
import type { ApiSuccessBody, ListMeta } from '@shared/errors';

export function sendOk(res: Response, data: unknown, status = 200): void {
  const body: ApiSuccessBody<unknown> = { success: true, data };
  res.status(status).json(body);
}

export function sendList(res: Response, data: unknown[], meta: ListMeta): void {
  const body: ApiSuccessBody<unknown[]> = { success: true, data, meta };
  res.status(200).json(body);
}

export function sendNoContent(res: Response): void {
  res.status(204).end();
}
