import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env';
import { logger, requestLogSerializers } from './lib/logger';
import { requireCsrfHeader } from './middlewares/csrf';
import { errorHandler, notFoundHandler } from './middlewares/error-handler';
import { requestId } from './middlewares/request-id';
import { iclockRouter } from './modules/attendance/iclock.routes';
import { apiRouter } from './routes';

export function createApp(): Express {
  const e = env();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', e.TRUST_PROXY);
  app.set('query parser', 'simple');

  app.use(helmet());
  app.use(cookieParser());
  app.use(requestId);
  app.use(
    pinoHttp({
      logger: logger(),
      serializers: requestLogSerializers,
      genReqId: (_req, res) => res.getHeader('X-Request-Id')?.toString() ?? '',
      autoLogging: e.NODE_ENV !== 'test',
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  // The web server may or may not strip /api before it reaches Node (architecture.md §7).
  const router = apiRouter();
  // The attendance machine has no cookies or login, so the browser CSRF header doesn't apply (trd.md §5.8).
  app.use(`${e.API_PREFIX}/iclock`, iclockRouter);
  app.use(e.API_PREFIX, requireCsrfHeader, router);
  app.use(e.API_PREFIX, notFoundHandler);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
