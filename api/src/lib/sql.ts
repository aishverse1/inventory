/** Small SQL helpers shared by the services. */
import type { Db } from '../db/pool';
import { notFound } from './errors';

/**
 * Build the "SET col = $1, col2 = $2" part of an UPDATE from a partial object.
 * Only fields listed in `columns` can be updated (column names never come from user input),
 * and fields left `undefined` are skipped.
 */
export function buildSetClause(changes: Record<string, unknown>, columns: Record<string, string>) {
  const assignments: string[] = [];
  const values: unknown[] = [];
  for (const [field, column] of Object.entries(columns)) {
    if (changes[field] === undefined) continue;
    values.push(changes[field]);
    assignments.push(`${column} = $${values.length}`);
  }
  return { assignments, values };
}

const ACTIVE_TABLES = { product: 'products', warehouse: 'warehouses', supplier: 'suppliers' } as const;

/** Throw a 404 unless the row exists and is not soft-deleted. */
export async function assertActive(db: Db, entity: keyof typeof ACTIVE_TABLES, id: number) {
  const table = ACTIVE_TABLES[entity];
  const { rowCount } = await db.query(`SELECT 1 FROM ${table} WHERE id = $1 AND deleted_at IS NULL`, [id]);
  if (!rowCount) throw notFound(`${entity[0].toUpperCase()}${entity.slice(1)} ${id}`);
}

/** Make text safe to use inside an ILIKE pattern ("50%" should match literally). */
export function likePattern(search: string) {
  return `%${search.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}
