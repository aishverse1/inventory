/** Reports: generated nightly by the report CronJob, stored in MinIO, listed from Postgres. */
import type { Db } from '../../db/pool';
import { toCsv } from '../../lib/csv';
import { notFound } from '../../lib/errors';

const COLUMNS = `id, kind, object_key AS "objectKey", row_count AS "rowCount",
                 size_bytes AS "sizeBytes", created_at AS "createdAt"`;

export async function listReports(db: Db, filters: { limit: number; offset: number }) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS} FROM reports ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
    [filters.limit, filters.offset],
  );
  return rows;
}

export async function getReport(db: Db, id: number) {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM reports WHERE id = $1`, [id]);
  if (rows.length === 0) throw notFound(`Report ${id}`);
  return rows[0];
}

/** Build the nightly stock report: one row per product per warehouse. */
export async function buildStockReport(db: Db) {
  const { rows } = await db.query(
    `SELECT p.sku, p.name AS product, w.code AS warehouse, s.quantity,
            p.reorder_level AS reorder_level,
            CASE WHEN totals.total <= p.reorder_level THEN 'yes' ELSE 'no' END AS low_stock
       FROM stock_levels s
       JOIN products p ON p.id = s.product_id AND p.deleted_at IS NULL
       JOIN warehouses w ON w.id = s.warehouse_id AND w.deleted_at IS NULL
       JOIN (SELECT product_id, SUM(quantity) AS total FROM stock_levels GROUP BY product_id) totals
         ON totals.product_id = p.id
      ORDER BY p.sku, w.code`,
  );
  const csv = toCsv(rows, ['sku', 'product', 'warehouse', 'quantity', 'reorder_level', 'low_stock']);
  return { csv, rowCount: rows.length };
}

export async function saveReportRecord(
  db: Db,
  report: { kind: string; objectKey: string; rowCount: number; sizeBytes: number },
) {
  const { rows } = await db.query(
    `INSERT INTO reports (kind, object_key, row_count, size_bytes) VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
    [report.kind, report.objectKey, report.rowCount, report.sizeBytes],
  );
  return rows[0];
}
