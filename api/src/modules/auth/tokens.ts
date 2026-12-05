/**
 * Tokens:
 *  - access token: a short-lived JWT (15 min by default) sent as `Authorization: Bearer ...`
 *  - refresh token: a long random string, stored hashed in the database, exchanged for a
 *    new access token. It is rotated on every use and revoked on logout.
 */
import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../../config';
import { unauthorized } from '../../lib/errors';

export type Role = 'admin' | 'viewer';
export const ROLES: Role[] = ['admin', 'viewer'];

export interface AuthUser {
  id: number;
  email: string;
  role: Role;
}

const ISSUER = 'inventory-api';

function jwtSecret(): string {
  if (!config.JWT_SECRET) throw new Error('JWT_SECRET is not configured');
  return config.JWT_SECRET;
}

export function signAccessToken(user: AuthUser): string {
  return jwt.sign({ email: user.email, role: user.role }, jwtSecret(), {
    subject: String(user.id),
    issuer: ISSUER,
    algorithm: 'HS256',
    expiresIn: config.ACCESS_TOKEN_TTL_SECONDS,
  });
}

/** Returns the user inside a valid token, or throws 401. */
export function verifyAccessToken(token: string): AuthUser {
  try {
    const payload = jwt.verify(token, jwtSecret(), { algorithms: ['HS256'], issuer: ISSUER }) as jwt.JwtPayload;
    if (!ROLES.includes(payload.role)) throw new Error('unknown role');
    return { id: Number(payload.sub), email: payload.email, role: payload.role };
  } catch {
    throw unauthorized('Invalid or expired token');
  }
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function newRefreshToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}
