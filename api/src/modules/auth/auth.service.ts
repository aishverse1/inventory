/**
 * Login, token refresh (with reuse detection), logout and password changes.
 *
 * Refresh tokens are rotated on every use. If a token that was already rotated is used
 * again, someone else probably has a copy of it, so ALL of that user's sessions are revoked.
 */
import bcrypt from 'bcryptjs';
import { config } from '../../config';
import { type Db, pool, withTransaction } from '../../db/pool';
import { writeAudit } from '../../lib/audit';
import { HttpError, unauthorized } from '../../lib/errors';
import { type AuthUser, hashToken, newRefreshToken, signAccessToken } from './tokens';

export const BCRYPT_ROUNDS = 10;
// Used when the email doesn't exist, so a wrong email takes as long as a wrong password
// (otherwise response time would reveal which emails have accounts).
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

/** Two browser tabs can refresh with the same token at the same moment; that's not theft. */
const REUSE_GRACE_SECONDS = 10;

export type RevokeReason =
  | 'rotated'
  | 'logout'
  | 'reuse_detected'
  | 'password_changed'
  | 'password_reset'
  | 'user_deactivated';

export interface Session {
  accessToken: string;
  refreshToken: string; // sent to the browser as an httpOnly cookie, never in the JSON body
  expiresIn: number; // seconds until the access token expires
  user: AuthUser;
}

async function startSession(db: Db, user: AuthUser): Promise<Session> {
  const refresh = newRefreshToken();
  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(days => $3))`,
    [user.id, refresh.hash, config.REFRESH_TOKEN_TTL_DAYS],
  );
  return {
    accessToken: signAccessToken(user),
    refreshToken: refresh.token,
    expiresIn: config.ACCESS_TOKEN_TTL_SECONDS,
    user,
  };
}

/** End every session of a user (they must log in again everywhere). */
export async function revokeAllSessions(db: Db, userId: number, reason: RevokeReason) {
  await db.query(
    `UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = $2
      WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId, reason],
  );
}

export async function login(email: string, password: string): Promise<Session> {
  const { rows } = await pool.query(
    'SELECT id, email, role, active, password_hash FROM users WHERE email = $1',
    [email.toLowerCase()],
  );
  const row = rows[0];
  const passwordOk = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !passwordOk) throw unauthorized('Invalid email or password');
  if (!row.active) throw new HttpError(403, 'ACCOUNT_DEACTIVATED', 'This account has been deactivated');

  return startSession(pool, { id: row.id, email: row.email, role: row.role });
}

/** Exchange a refresh token for a new session. The old token stops working (rotation). */
export async function refresh(refreshToken: string): Promise<Session> {
  const outcome = await withTransaction(async (client) => {
    // Lock the token row so two refreshes with the same token run one after the other.
    const { rows } = await client.query(
      `SELECT rt.id, rt.user_id, rt.revoked_reason, rt.expires_at < now() AS expired,
              rt.revoked_at < now() - make_interval(secs => $2) AS revoked_before_grace,
              u.email, u.role, u.active
         FROM refresh_tokens rt JOIN users u ON u.id = rt.user_id
        WHERE rt.token_hash = $1
        FOR UPDATE OF rt`,
      [hashToken(refreshToken), REUSE_GRACE_SECONDS],
    );
    const token = rows[0];
    if (!token) return { ok: false as const };

    if (token.revoked_reason) {
      if (token.revoked_reason === 'rotated' && token.revoked_before_grace) {
        // A token we already replaced is being used again: treat it as stolen.
        await revokeAllSessions(client, token.user_id, 'reuse_detected');
        await writeAudit(client, {
          userId: token.user_id,
          action: 'auth.refresh_reuse_detected',
          entityType: 'user',
          entityId: token.user_id,
        });
        return { ok: false as const, reuse: true };
      }
      return { ok: false as const };
    }
    if (token.expired || !token.active) return { ok: false as const };

    await client.query(`UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'rotated' WHERE id = $1`, [
      token.id,
    ]);
    return { ok: true as const, session: await startSession(client, { id: token.user_id, email: token.email, role: token.role }) };
  });

  // Thrown after the transaction so the "revoke everything" above is committed.
  if (!outcome.ok) {
    throw unauthorized(
      'reuse' in outcome
        ? 'This session was ended for security reasons. Please log in again.'
        : 'Refresh token is invalid or expired',
    );
  }
  return outcome.session;
}

export async function logout(refreshToken: string) {
  await pool.query(
    `UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'logout'
      WHERE token_hash = $1 AND revoked_at IS NULL`,
    [hashToken(refreshToken)],
  );
}

/** A user changes their own password. All other sessions end; this one gets a fresh session. */
export async function changePassword(user: AuthUser, currentPassword: string, newPassword: string): Promise<Session> {
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [user.id]);
  if (!rows[0] || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
    throw unauthorized('Current password is wrong');
  }
  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  return withTransaction(async (client) => {
    await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [user.id, passwordHash]);
    await revokeAllSessions(client, user.id, 'password_changed');
    await writeAudit(client, { userId: user.id, action: 'auth.password_change', entityType: 'user', entityId: user.id });
    return startSession(client, user);
  });
}
