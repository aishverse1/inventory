import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { HttpError } from '../../src/lib/errors';
import { authenticate, canRead, canWrite } from '../../src/middleware/auth';
import { signAccessToken, verifyAccessToken } from '../../src/modules/auth/tokens';

const admin = { id: 1, email: 'a@x.io', role: 'admin' as const };
const viewer = { id: 2, email: 'v@x.io', role: 'viewer' as const };

/** Run a middleware and return the error it threw (or undefined if it called next()). */
async function run(middleware: (req: Request, res: Response, next: () => void) => unknown, req: Partial<Request>) {
  try {
    let calledNext = false;
    await middleware(req as Request, {} as Response, () => (calledNext = true));
    return calledNext ? undefined : new Error('next() not called');
  } catch (err) {
    return err as HttpError;
  }
}

describe('access tokens', () => {
  it('round-trips the user', () => {
    expect(verifyAccessToken(signAccessToken(admin))).toEqual(admin);
  });

  it('rejects a token signed with another secret', () => {
    const forged = jwt.sign({ role: 'admin' }, 'some-other-secret-some-other-secret', { subject: '1' });
    expect(() => verifyAccessToken(forged)).toThrow(HttpError);
  });

  it('rejects an expired token', () => {
    const expired = jwt.sign({ email: 'a@x.io', role: 'admin' }, process.env.JWT_SECRET!, {
      subject: '1',
      issuer: 'inventory-api',
      expiresIn: -10,
    });
    expect(() => verifyAccessToken(expired)).toThrow('Invalid or expired token');
  });
});

// (A valid token is looked up in the database: covered by integration/auth.test.ts.)
describe('authenticate middleware', () => {
  const header = (value?: string) => ({ get: (name: string) => (name === 'authorization' ? value : undefined) });

  it('401 without a bearer token', async () => {
    expect(await run(authenticate, header(undefined) as Partial<Request>)).toMatchObject({ status: 401 });
  });

  it('401 for a forged token, before touching the database', async () => {
    const forged = jwt.sign({ role: 'admin' }, 'some-other-secret-some-other-secret', { subject: '1' });
    expect(await run(authenticate, header(`Bearer ${forged}`) as Partial<Request>)).toMatchObject({ status: 401 });
  });
});

describe('role checks', () => {
  it('admin can read and write', async () => {
    expect(await run(canRead, { user: admin })).toBeUndefined();
    expect(await run(canWrite, { user: admin })).toBeUndefined();
  });

  it('viewer can read but not write (403)', async () => {
    expect(await run(canRead, { user: viewer })).toBeUndefined();
    expect(await run(canWrite, { user: viewer })).toMatchObject({ status: 403 });
  });

  it('no user means 401', async () => {
    expect(await run(canRead, {})).toMatchObject({ status: 401 });
  });
});
