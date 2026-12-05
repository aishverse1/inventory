/**
 * Prometheus metrics, served at GET /metrics and scraped by the OTel Collector.
 */
import type { NextFunction, Request, Response } from 'express';
import client from 'prom-client';

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry }); // CPU, memory, event loop lag...

export const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2, 5],
  registers: [registry],
});

/** Business metric: how many stock movements were written (one per ledger row). */
export const stockMovementsTotal = new client.Counter({
  name: 'stock_movements_total',
  help: 'Stock movements written to the ledger',
  labelNames: ['reason', 'direction'],
  registers: [registry],
});

/** Counts requests that re-used an Idempotency-Key and got the saved response back. */
export const idempotencyReplaysTotal = new client.Counter({
  name: 'idempotency_replays_total',
  help: 'Duplicate requests answered from the idempotency store',
  labelNames: ['endpoint'],
  registers: [registry],
});

/** Time spent waiting for a stock row lock (high values mean contention). */
export const stockLockWaitSeconds = new client.Histogram({
  name: 'stock_lock_wait_seconds',
  help: 'Time waiting to lock stock rows',
  buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5],
  registers: [registry],
});

/** Express middleware that records the latency of every request. */
export function measureRequests(req: Request, res: Response, next: NextFunction) {
  const stopTimer = httpRequestDuration.startTimer();
  res.on('finish', () => {
    // Use the route pattern (/api/products/:id), not the raw URL, to keep label count small.
    const route = req.route ? `${req.baseUrl}${req.route.path}` : 'unmatched';
    stopTimer({ method: req.method, route, status: String(res.statusCode) });
  });
  next();
}
