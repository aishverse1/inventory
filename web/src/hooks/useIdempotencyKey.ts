import { useCallback, useState } from 'react'

/**
 * One Idempotency-Key per user action.
 *
 * The key is created when a form opens and stays the same through double-clicks and
 * automatic retries, so the API applies the action at most once. Call `renew()` after
 * a success so the NEXT action gets a fresh key.
 */
export function useIdempotencyKey() {
  const [key, setKey] = useState(() => crypto.randomUUID())
  const renew = useCallback(() => setKey(crypto.randomUUID()), [])
  return { key, renew }
}
