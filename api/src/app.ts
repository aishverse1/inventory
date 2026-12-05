/**
 * Builds the Express app. Kept separate from server.ts so tests can use it without
 * opening a port.
 *
 * Request pipeline:
 *   helmet headers -> request log -> metrics -> JSON body -> rate limit
 *   -> authenticate (JWT) -> route (role check, Zod validation, service) -> error handler
 */
import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { logger } from './lib/logger';
import { measureRequests, registry } from './lib/metrics';
import { authenticate } from './middleware/auth';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { apiRateLimit } from './middleware/rateLimit';
import { auditRouter } from './modules/audit/audit.routes';
import { authRouter } from './modules/auth/auth.routes';
import { healthRouter } from './modules/health.routes';
import { productsRouter } from './modules/products/products.routes';
import { purchasingRouter } from './modules/purchasing/purchasing.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { stockRouter } from './modules/stock/stock.routes';
import { suppliersRouter } from './modules/suppliers/suppliers.routes';
import { usersRouter } from './modules/users/users.routes';
import { warehousesRouter } from './modules/warehouses/warehouses.routes';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // we run behind the ingress; use its X-Forwarded-For for client IPs

  app.use(helmet());
  app.use(
    pinoHttp({
      logger,
      // Re-use the request id from the ingress if present, so logs line up end to end.
      genReqId: (req, res) => {
        const id = (req.headers['x-request-id'] as string) || randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
      autoLogging: { ignore: (req) => req.url === '/metrics' || req.url?.startsWith('/health') === true },
    }),
  );
  app.use(measureRequests);
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser()); // reads the refresh-token cookie

  // Infrastructure endpoints (not routed by the ingress; only reachable inside the cluster)
  app.use('/health', healthRouter);
  app.get('/metrics', async (_req, res) => {
    res.type(registry.contentType).send(await registry.metrics());
  });

  // The public API
  const api = express.Router();
  api.use(apiRateLimit);
  api.use('/auth', authRouter); // login and refresh work without a token
  api.use(authenticate); // everything below requires a valid access token
  api.use('/users', usersRouter);
  api.use('/products', productsRouter);
  api.use('/warehouses', warehousesRouter);
  api.use('/suppliers', suppliersRouter);
  api.use('/stock', stockRouter);
  api.use('/purchase-orders', purchasingRouter);
  api.use('/reports', reportsRouter);
  api.use('/audit', auditRouter);
  app.use('/api', api);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
