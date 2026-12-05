/**
 * Nightly report job, run by a Kubernetes CronJob:
 *   1. read current stock levels from Postgres
 *   2. write them as CSV to MinIO
 *   3. record the report in the `reports` table so the API can list it
 *
 * A CronJob starts one run per schedule, so there is no queue or de-duplication here.
 * Usage: node --require ./dist/telemetry.js dist/jobs/nightlyReport.js
 */
import { pool } from '../db/pool';
import { logger } from '../lib/logger';
import { uploadReport } from '../lib/storage';
import { buildStockReport, saveReportRecord } from '../modules/reports/reports.service';
import { shutdownTelemetry } from '../telemetry';

export async function runStockReport(now = new Date()) {
  const { csv, rowCount } = await buildStockReport(pool);
  const timestamp = now.toISOString().replace(/[:.]/g, '-'); // safe for file names
  const objectKey = `stock-levels/stock-levels-${timestamp}.csv`;

  await uploadReport(objectKey, csv, 'text/csv');
  return saveReportRecord(pool, {
    kind: 'stock_levels',
    objectKey,
    rowCount,
    sizeBytes: Buffer.byteLength(csv),
  });
}

if (require.main === module) {
  runStockReport()
    .then((report) => logger.info({ report }, 'stock report saved'))
    .catch((err) => {
      logger.error({ err }, 'stock report failed');
      process.exitCode = 1; // CronJob marks the run as failed
    })
    .finally(async () => {
      await pool.end();
      await shutdownTelemetry();
    });
}
