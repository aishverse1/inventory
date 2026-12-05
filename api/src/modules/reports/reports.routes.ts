/**
 * GET /api/reports                 list generated reports
 * GET /api/reports/:id/download    stream the CSV from MinIO (MinIO itself is never exposed)
 */
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { pool } from '../../db/pool';
import { downloadReport } from '../../lib/storage';
import { idParams, pagination } from '../../lib/validation';
import { canRead } from '../../middleware/auth';
import * as reports from './reports.service';

export const reportsRouter = Router();

reportsRouter.get('/', canRead, async (req, res) => {
  const query = pagination.parse(req.query);
  res.json({ items: await reports.listReports(pool, query) });
});

reportsRouter.get('/:id/download', canRead, async (req, res) => {
  const { id } = idParams.parse(req.params);
  const report = await reports.getReport(pool, id);
  const stream = await downloadReport(report.objectKey);
  res.attachment(report.objectKey.split('/').pop());
  res.type('text/csv');
  await pipeline(stream, res);
});
