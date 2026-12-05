/**
 * Idempotency: makes "write" requests safe to retry.
 *
 * The client sends an `Idempotency-Key` header (e.g. a UUID it generates once per
 * button click). The first request with that key does the work and saves its response.
 * Any repeat (double-click, network retry, retry after a 503) gets the saved response
 * back instead of changing stock a second time.
 *
 * The key is stored in the SAME transaction as the work. So if the work fails and
 * rolls back, the key is not saved either, and the client can simply retry.
 * If two requests with the same key arrive at once, Postgres makes the second one
 * wait on the primary key until the first commits, then it sees the saved response.
 */
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { withTransaction } from '../db/pool';
import { unauthorized, unprocessable } from './errors';
import { idempotencyReplaysTotal } from './metrics';

export interface IdempotentResult {
  status: number;
  body: unknown;
  replayed: boolean;
}

export function readIdempotencyKey(req: Request): string {
  const key = req.get('Idempotency-Key');
  if (!key) {
    throw unprocessable(
      'IDEMPOTENCY_KEY_REQUIRED',
      'Send an Idempotency-Key header (for example a UUID) so the request is safe to retry',
    );
  }
  if (key.length < 8 || key.length > 200) {
    throw unprocessable('INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key must be 8 to 200 characters');
  }
  return key;
}

const hashRequest = (body: unknown) => createHash('sha256').update(JSON.stringify(body)).digest('hex');

/**
 * Run `work` in a transaction, at most once per (user, Idempotency-Key).
 *
 * @param endpoint     a stable name for the operation, e.g. 'stock.movement'
 * @param requestBody  the validated input; re-using a key with a different body is rejected
 */
export async function runIdempotent(
  req: Request,
  endpoint: string,
  requestBody: unknown,
  work: (client: PoolClient) => Promise<{ status: number; body: unknown }>,
): Promise<IdempotentResult> {
  if (!req.user) throw unauthorized();
  const userId = req.user.id;
  const key = readIdempotencyKey(req);
  const requestHash = hashRequest(requestBody);

  const result = await withTransaction(async (client) => {
    // Claim the key. If someone already claimed it, nothing is inserted.
    const claimed = await client.query(
      `INSERT INTO idempotency_keys (user_id, key, endpoint, request_hash)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, key) DO NOTHING`,
      [userId, key, endpoint, requestHash],
    );

    if (claimed.rowCount === 0) {
      // Seen before: return the saved response instead of doing the work again.
      const { rows } = await client.query(
        `SELECT endpoint, request_hash, response_status, response_body
           FROM idempotency_keys WHERE user_id = $1 AND key = $2`,
        [userId, key],
      );
      const saved = rows[0];
      if (saved.endpoint !== endpoint || saved.request_hash !== requestHash) {
        throw unprocessable(
          'IDEMPOTENCY_KEY_REUSED',
          'This Idempotency-Key was already used for a different request',
        );
      }
      return { status: saved.response_status, body: saved.response_body, replayed: true };
    }

    const response = await work(client);
    await client.query(
      `UPDATE idempotency_keys SET response_status = $3, response_body = $4
        WHERE user_id = $1 AND key = $2`,
      [userId, key, response.status, JSON.stringify(response.body)],
    );
    return { ...response, replayed: false };
  });

  if (result.replayed) idempotencyReplaysTotal.inc({ endpoint });
  return result;
}
