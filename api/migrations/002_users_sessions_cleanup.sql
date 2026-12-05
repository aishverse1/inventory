-- 002: user deactivation, session revocation reasons (for refresh-token reuse detection),
-- and indexes for the nightly cleanup job.

-- Deactivated users can't log in, refresh, or use an existing access token.
ALTER TABLE users ADD COLUMN active BOOLEAN NOT NULL DEFAULT true;

-- Why a refresh token stopped working. Re-using a token that was 'rotated' (exchanged for a
-- new one) means it was probably stolen, so all of that user's sessions are revoked.
ALTER TABLE refresh_tokens ADD COLUMN revoked_reason TEXT CHECK (revoked_reason IN (
  'rotated', 'logout', 'reuse_detected', 'password_changed', 'password_reset', 'user_deactivated'));
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);
CREATE INDEX refresh_tokens_expires_idx ON refresh_tokens (expires_at);

-- The cleanup job deletes idempotency keys older than a day.
CREATE INDEX idempotency_keys_created_idx ON idempotency_keys (created_at);
