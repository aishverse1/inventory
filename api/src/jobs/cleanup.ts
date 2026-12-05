/**
 * Nightly cleanup job, run by a Kubernetes CronJob. Deletes data that is only needed for a
 * while, so tables don't grow forever:
 *   - idempotency keys older than IDEMPOTENCY_KEY_RETENTION_HOURS (default 24): a retry with
 *     the same key after that is treated as a new request
 *   - refresh tokens that expired or were revoked more than SESSION_RETENTION_DAYS ago
 *   - audit log entries older than AUDIT_LOG_RETENTION_DAYS (default 365; 0 = keep forever)
 * The stock ledger (stock_movements) is never deleted.
 *
 * Usage: node --require ./dist/telemetry.js dist/jobs/cleanup.js
 */
import { config } from '../config';
import { type Db, pool } from '../db/pool';
import { logger } from '../lib/logger';
import { shutdownTelemetry } from '../telemetry';

const BATCH = 5_000; // delete in small batches so no single statement holds locks for long

/** Run `DELETE ... WHERE id IN (SELECT ... LIMIT n)` until nothing is left; return the total. */
async function deleteInBatches(db: Db, table: string, key: string, where: string, params: unknown[]) {
  let total = 0;
  for (;;) {
    const { rowCount } = await db.query(
      `DELETE FROM ${table} WHERE ${key} IN (SELECT ${key} FROM ${table} WHERE ${where} LIMIT ${BATCH})`,
      params,
    );
    total += rowCount ?? 0;
    if (!rowCount || rowCount < BATCH) return total;
  }
}

export async function runCleanup(db: Db = pool) {
  const idempotencyKeys = await deleteInBatches(
    db,
    'idempotency_keys',
    'ctid', // this table has a two-column key; ctid is Postgres's row id
    `created_at < now() - make_interval(hours => $1)`,
    [config.IDEMPOTENCY_KEY_RETENTION_HOURS],
  );
  const sessions = await deleteInBatches(
    db,
    'refresh_tokens',
    'id',
    `COALESCE(revoked_at, expires_at) < now() - make_interval(days => $1)
       AND (revoked_at IS NOT NULL OR expires_at < now())`,
    [config.SESSION_RETENTION_DAYS],
  );
  const auditEntries =
    config.AUDIT_LOG_RETENTION_DAYS > 0
      ? await deleteInBatches(db, 'audit_log', 'id', `created_at < now() - make_interval(days => $1)`, [
          config.AUDIT_LOG_RETENTION_DAYS,
        ])
      : 0;
  return { idempotencyKeys, sessions, auditEntries };
}

if (require.main === module) {
  runCleanup()
    .then((deleted) => logger.info({ deleted }, 'cleanup finished'))
    .catch((err) => {
      logger.error({ err }, 'cleanup failed');
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
      await shutdownTelemetry();
    });
}
