/**
 * User accounts (admin only, except changing your own password: see auth.service.ts).
 * Guards: an admin can't change their own role or deactivate themselves, and the last
 * active admin can't be removed (nobody could manage the system any more).
 */
import bcrypt from 'bcryptjs';
import type { PoolClient } from 'pg';
import type { Db } from '../../db/pool';
import { conflict, notFound } from '../../lib/errors';
import { BCRYPT_ROUNDS, revokeAllSessions } from '../auth/auth.service';
import type { AuthUser, Role } from '../auth/tokens';

const COLUMNS = `id, email, role, active, created_at AS "createdAt"`;

export async function createUser(db: Db, email: string, password: string, role: Role): Promise<AuthUser> {
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const { rows } = await db.query(
    `INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
    [email.toLowerCase(), passwordHash, role],
  );
  return rows[0];
}

export async function listUsers(db: Db) {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM users ORDER BY email`);
  return rows;
}

export async function updateUser(
  client: PoolClient,
  actorId: number,
  id: number,
  changes: { role?: Role; active?: boolean },
) {
  if (id === actorId) {
    throw conflict('CANNOT_CHANGE_SELF', 'You cannot change your own role or deactivate yourself');
  }
  const { rows } = await client.query(
    `UPDATE users SET role = COALESCE($2, role), active = COALESCE($3, active)
      WHERE id = $1 RETURNING ${COLUMNS}`,
    [id, changes.role ?? null, changes.active ?? null],
  );
  if (rows.length === 0) throw notFound(`User ${id}`);

  const admins = await client.query(`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND active`);
  if (admins.rows[0].n === 0) {
    throw conflict('LAST_ADMIN', 'At least one active admin must remain'); // rolls the change back
  }
  if (changes.active === false) await revokeAllSessions(client, id, 'user_deactivated');
  return rows[0];
}

export async function resetPassword(client: PoolClient, id: number, newPassword: string) {
  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  const { rowCount } = await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, passwordHash]);
  if (!rowCount) throw notFound(`User ${id}`);
  await revokeAllSessions(client, id, 'password_reset');
}
