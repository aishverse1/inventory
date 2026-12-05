import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HttpError, toHttpError } from '../../src/lib/errors';

describe('toHttpError', () => {
  it('passes HttpError through unchanged', () => {
    const err = new HttpError(404, 'NOT_FOUND', 'nope');
    expect(toHttpError(err)).toBe(err);
  });

  it('turns Zod errors into 422 with field paths', () => {
    const result = z.object({ quantity: z.number().positive() }).safeParse({ quantity: -1 });
    const err = toHttpError(result.error);
    expect(err.status).toBe(422);
    expect(err.details).toEqual([{ path: 'quantity', message: expect.any(String) }]);
  });

  it.each([
    [{ code: '23514', constraint: 'stock_never_negative' }, 409, 'INSUFFICIENT_STOCK'],
    [{ code: '23514', constraint: 'other' }, 409, 'CONSTRAINT_VIOLATION'],
    [{ code: '23505' }, 409, 'ALREADY_EXISTS'],
    [{ code: '23503' }, 409, 'INVALID_REFERENCE'],
    [{ code: '40P01' }, 503, 'RETRY_LATER'],
    [{ code: '55P03' }, 503, 'RETRY_LATER'],
    [{ code: 'ECONNREFUSED' }, 503, 'RETRY_LATER'],
    [{ code: '08006' }, 503, 'RETRY_LATER'],
    [{ message: 'timeout exceeded when trying to connect' }, 503, 'RETRY_LATER'],
    [{ type: 'entity.parse.failed' }, 400, 'INVALID_JSON'],
  ])('maps %o to %i', (input, status, code) => {
    const err = toHttpError(input);
    expect(err.status).toBe(status);
    expect(err.code).toBe(code);
  });

  it('hides unknown errors behind a generic 500', () => {
    const err = toHttpError(new Error('secret internal detail'));
    expect(err.status).toBe(500);
    expect(err.message).not.toContain('secret');
  });
});
