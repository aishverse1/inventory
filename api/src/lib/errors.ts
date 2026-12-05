/**
 * One error type for everything the API returns, plus the mapping from
 * validation / database failures to the right HTTP status.
 *
 *   401 not logged in          403 wrong role          404 not found
 *   409 conflicts with data    422 invalid input       429 too many requests
 *   503 database busy/down -> safe to retry with the same Idempotency-Key
 */
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const unauthorized = (message = 'Authentication required') =>
  new HttpError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'You do not have permission to do this') =>
  new HttpError(403, 'FORBIDDEN', message);
export const notFound = (what: string) => new HttpError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code: string, message: string, details?: unknown) =>
  new HttpError(409, code, message, details);
export const unprocessable = (code: string, message: string, details?: unknown) =>
  new HttpError(422, code, message, details);

const retryLater = (message: string) => new HttpError(503, 'RETRY_LATER', message);

/** Postgres error codes we know how to explain (https://www.postgresql.org/docs/current/errcodes-appendix.html). */
const CONNECTION_ERROR_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', '57P01', '57P02', '57P03']);

function fromDatabaseError(err: { code?: string; constraint?: string; message?: string }): HttpError | null {
  switch (err.code) {
    case '23514': // check_violation
      return err.constraint === 'stock_never_negative'
        ? conflict('INSUFFICIENT_STOCK', 'Stock cannot go below zero')
        : conflict('CONSTRAINT_VIOLATION', 'The change breaks a data rule');
    case '23505': // unique_violation
      return conflict('ALREADY_EXISTS', 'A record with the same unique value already exists');
    case '23503': // foreign_key_violation
      return conflict('INVALID_REFERENCE', 'A related record is missing or still in use');
    case '40001': // serialization_failure
    case '40P01': // deadlock_detected
    case '55P03': // lock_not_available (our lock_timeout)
      return retryLater('The database was busy; please retry');
  }
  const message = err.message ?? '';
  if (
    (err.code && (CONNECTION_ERROR_CODES.has(err.code) || err.code.startsWith('08'))) ||
    message.includes('timeout exceeded when trying to connect') ||
    message.includes('Connection terminated')
  ) {
    return retryLater('The database is unavailable; please retry');
  }
  return null;
}

/** Turn any thrown value into an HttpError. Unknown errors become a generic 500. */
export function toHttpError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
    return unprocessable('VALIDATION_FAILED', 'The request is not valid', details);
  }

  if (typeof err === 'object' && err !== null) {
    const e = err as { type?: string; code?: string; constraint?: string; message?: string };
    // Errors from express.json()
    if (e.type === 'entity.parse.failed') return new HttpError(400, 'INVALID_JSON', 'Request body is not valid JSON');
    if (e.type === 'entity.too.large') return new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');

    const dbError = fromDatabaseError(e);
    if (dbError) return dbError;
  }

  return new HttpError(500, 'INTERNAL_ERROR', 'Something went wrong');
}
