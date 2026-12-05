/** Warehouses (stock locations). */
import type { Db } from '../../db/pool';
import { conflict, notFound } from '../../lib/errors';
import { buildSetClause } from '../../lib/sql';

export interface WarehouseInput {
  code: string;
  name: string;
  address?: string | null;
}

const COLUMNS = `
  w.id, w.code, w.name, w.address,
  w.created_at AS "createdAt", w.updated_at AS "updatedAt"`;

export async function listWarehouses(db: Db) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS},
            COUNT(s.product_id) FILTER (WHERE s.quantity > 0)::int AS "productCount",
            COALESCE(SUM(s.quantity), 0)::int AS "totalUnits"
       FROM warehouses w
       LEFT JOIN stock_levels s ON s.warehouse_id = w.id
      WHERE w.deleted_at IS NULL
      GROUP BY w.id
      ORDER BY w.code`,
  );
  return rows;
}

/** One warehouse, with the quantity of every product it holds. */
export async function getWarehouse(db: Db, id: number) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS},
            COALESCE(
              json_agg(json_build_object(
                'productId', p.id, 'sku', p.sku, 'name', p.name, 'quantity', s.quantity
              ) ORDER BY p.sku) FILTER (WHERE p.id IS NOT NULL),
              '[]'
            ) AS stock
       FROM warehouses w
       LEFT JOIN stock_levels s ON s.warehouse_id = w.id AND s.quantity > 0
       LEFT JOIN products p ON p.id = s.product_id
      WHERE w.id = $1 AND w.deleted_at IS NULL
      GROUP BY w.id`,
    [id],
  );
  if (rows.length === 0) throw notFound(`Warehouse ${id}`);
  return rows[0];
}

export async function createWarehouse(db: Db, input: WarehouseInput) {
  const { rows } = await db.query(
    `INSERT INTO warehouses AS w (code, name, address) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
    [input.code, input.name, input.address ?? null],
  );
  return rows[0];
}

export async function updateWarehouse(db: Db, id: number, changes: Partial<WarehouseInput>) {
  const { assignments, values } = buildSetClause(changes, { code: 'code', name: 'name', address: 'address' });
  values.push(id);
  const { rows } = await db.query(
    `UPDATE warehouses AS w SET ${[...assignments, 'updated_at = now()'].join(', ')}
      WHERE id = $${values.length} AND deleted_at IS NULL
      RETURNING ${COLUMNS}`,
    values,
  );
  if (rows.length === 0) throw notFound(`Warehouse ${id}`);
  return rows[0];
}

export async function deleteWarehouse(db: Db, id: number) {
  const { rows } = await db.query(
    'SELECT COALESCE(SUM(quantity), 0)::int AS total FROM stock_levels WHERE warehouse_id = $1',
    [id],
  );
  if (rows[0].total > 0) {
    throw conflict('WAREHOUSE_HAS_STOCK', `Warehouse still holds ${rows[0].total} units; move them first`);
  }
  const result = await db.query(
    'UPDATE warehouses SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL',
    [id],
  );
  if (result.rowCount === 0) throw notFound(`Warehouse ${id}`);
}
