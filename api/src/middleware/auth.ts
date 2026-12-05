/**
 * Authentication (who are you?) and role-based access control (are you allowed?).
 *
 * Every /api route except login/refresh runs `authenticate`, and every route
 * declares which roles may call it:
 *     router.get('/',  canRead,  ...)   // admin or viewer
 *     router.post('/', canWrite, ...)   // admin only
 */
import type { NextFunction, Request, Response } from 'express';
import { pool } from '../db/pool';
import { forbidden, unauthorized } from '../lib/errors';
import { type Role, verifyAccessToken } from '../modules/auth/tokens';

/**
 * Checks the token's signature and expiry, then looks the user up (one primary-key query),
 * so a deactivation or role change takes effect on the very next request instead of when
 * the 15-minute token expires.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.get('authorization');
  if (!header?.startsWith('Bearer ')) throw unauthorized('Missing bearer token');
  const claims = verifyAccessToken(header.slice('Bearer '.length));

  const { rows } = await pool.query('SELECT id, email, role, active FROM users WHERE id = $1', [claims.id]);
  const user = rows[0];
  if (!user || !user.active) throw unauthorized('This account is deactivated or no longer exists');
  req.user = { id: user.id, email: user.email, role: user.role };
  next();
}

export function requireRole(...allowed: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) throw unauthorized();
    if (!allowed.includes(req.user.role)) throw forbidden();
    next();
  };
}

export const canRead = requireRole('admin', 'viewer');
export const canWrite = requireRole('admin');
