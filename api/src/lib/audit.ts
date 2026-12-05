/**
 * Audit trail: who did what, when. Always written inside the same transaction as
 * the change itself, so the log can never disagree with the data.
 */
import { trace } from '@opentelemetry/api';
import type { Db } from '../db/pool';

export interface AuditEntry {
  userId: number | null;
  action: string; // e.g. 'product.create', 'stock.remove'
  entityType: string; // e.g. 'product'
  entityId?: number | string | null;
  details?: Record<string, unknown>;
}

export async function writeAudit(db: Db, entry: AuditEntry) {
  // Link the audit row to the current trace so it can be found in Tempo/Loki.
  const traceId = trace.getActiveSpan()?.spanContext().traceId ?? null;
  await db.query(
    `INSERT INTO audit_log (user_id, action, entity_type, entity_id, details, trace_id)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      entry.userId,
      entry.action,
      entry.entityType,
      entry.entityId == null ? null : String(entry.entityId),
      entry.details ?? {},
      traceId,
    ],
  );
}
