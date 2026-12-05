/**
 * Authentication (who are you?) and role-based access control (are you allowed?).
 *
 * Every /api route except login/refresh runs `authenticate`, and every route
 * declares which roles may call it:
 *     router.get('/',  canRead,  ...)   // admin or viewer
 *     router.post('/', canWrite, ...)   // admin only
 */
import type { NextFunction, Request, Response } from 'express';
import { forbidden, unauthorized } from '../lib/errors';
import { type Role, verifyAccessToken } from '../modules/auth/tokens';

export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.get('authorization');
  if (!header?.startsWith('Bearer ')) throw unauthorized('Missing bearer token');
  req.user = verifyAccessToken(header.slice('Bearer '.length));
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
