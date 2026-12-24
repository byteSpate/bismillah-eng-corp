import { Router } from 'express';
import mongoose from 'mongoose';
import { sendOk } from '../../lib/respond';
import { publicRoute } from '../../middlewares/route-markers';

export const healthRouter = Router();

const VERSION = process.env.APP_VERSION ?? process.env.npm_package_version ?? '0.1.0';

healthRouter.get('/', publicRoute, (_req, res) => {
  const db = mongoose.connection.readyState === mongoose.ConnectionStates.connected ? 'up' : 'down';
  sendOk(res, { status: db === 'up' ? 'ok' : 'degraded', db, version: VERSION });
});
