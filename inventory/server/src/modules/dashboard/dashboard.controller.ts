import type { Request, Response } from 'express';
import { sendOk } from '../../lib/respond';
import { actorOf } from '../../middlewares/authenticate';
import * as dashboard from './dashboard.service';

export const noInput = {};

export async function summary(_req: Request, res: Response): Promise<void> {
  sendOk(res, await dashboard.summary(actorOf(res).role));
}
