/** Product catalogue: SQL lives here; HTTP concerns live in products.routes.ts. */
import type { Db } from '../../db/pool';
import { conflict, notFound } from '../../lib/errors';
import { buildSetClause, likePattern } from '../../lib/sql';

export interface ProductInput {
  sku: string;
  name: string;
  description?: string | null;
  reorderLevel?: number;
}

const COLUMNS = `
  p.id, p.sku, p.name, p.description,
  p.reorder_level AS "reorderLevel",
  p.created_at AS "createdAt", p.updated_at AS "updatedAt"`;

export async function listProducts(db: Db, filters: { search?: string; limit: number; offset: number }) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS}, COALESCE(SUM(s.quantity), 0)::int AS "totalQuantity"
       FROM products p
       LEFT JOIN stock_levels s ON s.product_id = p.id
      WHERE p.deleted_at IS NULL
        AND ($1::text IS NULL OR p.sku ILIKE $1 OR p.name ILIKE $1)
      GROUP BY p.id
      ORDER BY p.name
      LIMIT $2 OFFSET $3`,
    [filters.search ? likePattern(filters.search) : null, filters.limit, filters.offset],
  );
  return rows;
}

/** One product, with how many units each warehouse holds. */
export async function getProduct(db: Db, id: number) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS},
            COALESCE(SUM(s.quantity), 0)::int AS "totalQuantity",
            COALESCE(
              json_agg(json_build_object(
                'warehouseId', w.id, 'warehouseCode', w.code, 'warehouseName', w.name, 'quantity', s.quantity
              ) ORDER BY w.code) FILTER (WHERE w.id IS NOT NULL),
              '[]'
            ) AS stock
       FROM products p
       LEFT JOIN stock_levels s ON s.product_id = p.id
       LEFT JOIN warehouses w ON w.id = s.warehouse_id AND w.deleted_at IS NULL
      WHERE p.id = $1 AND p.deleted_at IS NULL
      GROUP BY p.id`,
    [id],
  );
  if (rows.length === 0) throw notFound(`Product ${id}`);
  return rows[0];
}

export async function createProduct(db: Db, input: ProductInput) {
  const { rows } = await db.query(
    `INSERT INTO products AS p (sku, name, description, reorder_level)
     VALUES ($1, $2, $3, $4)
     RETURNING ${COLUMNS}`,
    [input.sku, input.name, input.description ?? null, input.reorderLevel ?? 0],
  );
  return rows[0];
}

export async function updateProduct(db: Db, id: number, changes: Partial<ProductInput>) {
  const { assignments, values } = buildSetClause(changes, {
    sku: 'sku',
    name: 'name',
    description: 'description',
    reorderLevel: 'reorder_level',
  });
  values.push(id);
  const { rows } = await db.query(
    `UPDATE products AS p SET ${[...assignments, 'updated_at = now()'].join(', ')}
      WHERE id = $${values.length} AND deleted_at IS NULL
      RETURNING ${COLUMNS}`,
    values,
  );
  if (rows.length === 0) throw notFound(`Product ${id}`);
  return rows[0];
}

/** Soft delete: the row stays so the ledger and audit history still make sense. */
export async function deleteProduct(db: Db, id: number) {
  const { rows } = await db.query(
    'SELECT COALESCE(SUM(quantity), 0)::int AS total FROM stock_levels WHERE product_id = $1',
    [id],
  );
  if (rows[0].total > 0) {
    throw conflict('PRODUCT_HAS_STOCK', `Product still has ${rows[0].total} units in stock; remove them first`);
  }
  const result = await db.query(
    'UPDATE products SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL',
    [id],
  );
  if (result.rowCount === 0) throw notFound(`Product ${id}`);
}
