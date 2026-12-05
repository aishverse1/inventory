/** Suppliers we buy from. */
import type { Db } from '../../db/pool';
import { notFound } from '../../lib/errors';
import { buildSetClause } from '../../lib/sql';

export interface SupplierInput {
  name: string;
  email?: string | null;
  phone?: string | null;
}

const COLUMNS = `id, name, email, phone, created_at AS "createdAt", updated_at AS "updatedAt"`;

export async function listSuppliers(db: Db) {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM suppliers WHERE deleted_at IS NULL ORDER BY name`);
  return rows;
}

export async function getSupplier(db: Db, id: number) {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM suppliers WHERE id = $1 AND deleted_at IS NULL`, [id]);
  if (rows.length === 0) throw notFound(`Supplier ${id}`);
  return rows[0];
}

export async function createSupplier(db: Db, input: SupplierInput) {
  const { rows } = await db.query(
    `INSERT INTO suppliers (name, email, phone) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
    [input.name, input.email ?? null, input.phone ?? null],
  );
  return rows[0];
}

export async function updateSupplier(db: Db, id: number, changes: Partial<SupplierInput>) {
  const { assignments, values } = buildSetClause(changes, { name: 'name', email: 'email', phone: 'phone' });
  values.push(id);
  const { rows } = await db.query(
    `UPDATE suppliers SET ${[...assignments, 'updated_at = now()'].join(', ')}
      WHERE id = $${values.length} AND deleted_at IS NULL
      RETURNING ${COLUMNS}`,
    values,
  );
  if (rows.length === 0) throw notFound(`Supplier ${id}`);
  return rows[0];
}

export async function deleteSupplier(db: Db, id: number) {
  const result = await db.query('UPDATE suppliers SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (result.rowCount === 0) throw notFound(`Supplier ${id}`);
}
