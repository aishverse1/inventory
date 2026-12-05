/** Login, token refresh, logout, and user accounts. */
import bcrypt from 'bcryptjs';
import { config } from '../../config';
import { type Db, pool, withTransaction } from '../../db/pool';
import { unauthorized } from '../../lib/errors';
import { type AuthUser, hashToken, newRefreshToken, type Role, signAccessToken } from './tokens';

const BCRYPT_ROUNDS = 10;
// Used when the email doesn't exist, so a wrong email takes as long as a wrong password
// (otherwise response time would reveal which emails have accounts).
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number; // seconds until the access token expires
  user: AuthUser;
}

async function issueTokens(db: Db, user: AuthUser): Promise<TokenPair> {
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

export async function login(email: string, password: string): Promise<TokenPair> {
  const { rows } = await pool.query(
    'SELECT id, email, role, password_hash FROM users WHERE email = $1',
    [email.toLowerCase()],
  );
  const row = rows[0];
  const passwordOk = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !passwordOk) throw unauthorized('Invalid email or password');

  return issueTokens(pool, { id: row.id, email: row.email, role: row.role });
}

/** Exchange a refresh token for a new pair. The old refresh token stops working (rotation). */
export async function refresh(refreshToken: string): Promise<TokenPair> {
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE refresh_tokens SET revoked_at = now()
        WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
        RETURNING user_id`,
      [hashToken(refreshToken)],
    );
    if (rows.length === 0) throw unauthorized('Refresh token is invalid or expired');

    const user = await client.query('SELECT id, email, role FROM users WHERE id = $1', [rows[0].user_id]);
    if (user.rows.length === 0) throw unauthorized('User no longer exists');
    return issueTokens(client, user.rows[0]);
  });
}

export async function logout(refreshToken: string) {
  await pool.query(
    'UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL',
    [hashToken(refreshToken)],
  );
}

export async function createUser(db: Db, email: string, password: string, role: Role): Promise<AuthUser> {
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const { rows } = await db.query(
    `INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3)
     RETURNING id, email, role, created_at AS "createdAt"`,
    [email.toLowerCase(), passwordHash, role],
  );
  return rows[0];
}

export async function listUsers(db: Db) {
  const { rows } = await db.query(
    'SELECT id, email, role, created_at AS "createdAt" FROM users ORDER BY email',
  );
  return rows;
}
