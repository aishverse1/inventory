/**
 * Kubernetes probes:
 *   GET /health/live   the process is running (liveness)
 *   GET /health/ready  the process can reach Postgres (readiness: only then send it traffic)
 */
import { Router } from 'express';
import { pool } from '../db/pool';

export const healthRouter = Router();

healthRouter.get('/live', (_req, res) => {
  res.json({ status: 'ok' });
});

healthRouter.get('/ready', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'unavailable', reason: 'database unreachable' });
  }
});
