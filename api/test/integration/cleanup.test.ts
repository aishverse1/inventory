import { beforeEach, describe, expect, it } from 'vitest';
import { runCleanup } from '../../src/jobs/cleanup';
import { pool, resetDatabase } from '../helpers';

beforeEach(resetDatabase);

describe('nightly cleanup', () => {
  it('deletes only data past its retention period, never the stock ledger', async () => {
    await pool.query(`
      INSERT INTO idempotency_keys (user_id, key, endpoint, request_hash, created_at) VALUES
        (1, 'old-key-1234', 'x', 'h', now() - interval '2 days'),
        (1, 'new-key-1234', 'x', 'h', now() - interval '1 hour');
      INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked_at) VALUES
        (1, 'expired-long-ago', now() - interval '30 days', NULL),
        (1, 'revoked-long-ago', now() + interval '1 day', now() - interval '30 days'),
        (1, 'revoked-yesterday', now() + interval '1 day', now() - interval '1 day'),
        (1, 'still-valid', now() + interval '1 day', NULL);
      INSERT INTO audit_log (user_id, action, entity_type, created_at) VALUES
        (1, 'old', 'test', now() - interval '400 days'),
        (1, 'recent', 'test', now() - interval '10 days');`);

    expect(await runCleanup()).toEqual({ idempotencyKeys: 1, sessions: 2, auditEntries: 1 });

    const keys = await pool.query('SELECT key FROM idempotency_keys');
    expect(keys.rows.map((r) => r.key)).toEqual(['new-key-1234']);
    const tokens = await pool.query('SELECT token_hash FROM refresh_tokens ORDER BY token_hash');
    expect(tokens.rows.map((r) => r.token_hash)).toEqual(['revoked-yesterday', 'still-valid']);
    const audit = await pool.query(`SELECT action FROM audit_log WHERE entity_type = 'test'`);
    expect(audit.rows.map((r) => r.action)).toEqual(['recent']);

    expect(await runCleanup()).toEqual({ idempotencyKeys: 0, sessions: 0, auditEntries: 0 });
  });
});
